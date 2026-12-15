# HotelOS private Tailscale integration

Verification date: **2026-12-14, Asia/Tashkent**. Repository: `D:\bmi\loyiha`.

## Confirmed diagnosis

The original live local page rendered the login form. The real HTTPS URL returned the loading shell, made **no Fetch/XHR session request**, and repeatedly failed `/_next/hmr` with WebSocket HTTP 502. Loaded scripts identified Next.js 16.4.6's development Turbopack runtime. The browser API client already used relative `/api/...` URLs; it did not send remote browsers to their own localhost.

A controlled change established the immediate cause: adding **only** `javlonbee.tail410de4.ts.net` to Next's `allowedDevOrigins` restarted the existing development server. The same real HTTPS browser then rendered the full login form, requested `https://javlonbee.tail410de4.ts.net/api/auth/me`, received the expected unauthenticated 401, and stopped reporting HMR failures. This confirms the development-origin restriction was breaking development initialization through Serve. The diagnosis was not inferred solely from a WebSocket error. The installed Next documentation explicitly describes the restriction in `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/allowedDevOrigins.md`.

Independent problems were also found and fixed:

- The backend mutation guard/CORS accepted only one localhost origin. A rendered remote login would subsequently be rejected.
- Cookie security depended only on NODE_ENV, rather than the validated browser origin, making dual HTTP-local/HTTPS-remote operation inconsistent.
- The normal web package commands explicitly selected `0.0.0.0`; the old manually launched dev server therefore bypassed the launcher's intended loopback binding. Actual port inventory confirmed this exposure.
- The bot used a 30-second HTTP deadline for a 30-second Telegram long poll. `getMe` succeeded while idle polling repeatedly reported `TELEGRAM_NETWORK_ERROR`. Transport now allows 65 seconds with an explicit 30-second poll. A 31-second delayed-response regression and subsequent real idle polling both succeed. No bot handlers or delivery rules changed.

## Implemented architecture

```text
authorized employee browser -- private Tailscale HTTPS:443 --> Serve
                                                               |
                                                    127.0.0.1:3000
                                                    production Next
                                                    /api allowlist
                                                               |
                                                    127.0.0.1:3001
                                                    Nest API + guards
                                                               |
                                              loopback PostgreSQL / Redis
```

Local reception continues using **http://localhost:3000**. Remote users use **https://javlonbee.tail410de4.ts.net**. Each hostname has its own host-only session cookie and login; this is not cross-domain single sign-on.

- Browser API/PDF calls remain same-origin. Server-side forwarding permits only the existing browser controller roots and GET/POST/PATCH. Internal worker routes, health, Swagger and unknown roots return 404 at the web proxy. Invalid path segments are rejected. Only cookie, origin, content-type and CSRF headers are forwarded; worker Authorization and Tailscale identity headers are never forwarded as application credentials.
- Exact `WEB_ORIGINS` configuration validates canonical HTTPS origins; HTTP exceptions are restricted to loopback. Local `.env` and `.env.example` include the two intended origins. No wildcard CORS, broad `*.ts.net`, missing-origin mutation exception or CSRF bypass was added.
- Mutations through the proxy must match the browser-facing Host. Backend origin validation, role guards, opaque database-backed sessions, expiry/revocation and constant-time CSRF validation remain active.
- Cookies remain HttpOnly, SameSite=Strict and host-only. Validated HTTPS-origin login/logout sets Secure; explicitly allowed local HTTP works without Secure. Cookie decisions never trust arbitrary `X-Forwarded-Proto`. Express proxy trust, when configured, is restricted to loopback.
- Both manual default web commands and the managed web/API bind to loopback. Compose host ports for PostgreSQL/Redis/API/web remain loopback. Container-internal API/web binding is explicitly `0.0.0.0` so internal container networking still works; this does not publish wildcard host ports.
- Normal START builds `.next-hotelos` and runs production `next start`, without HMR. Development remains `npm.cmd run dev:web`; its exact Tailscale dev origin is allowed. Builds for browser acceptance use `.next-e2e` and cannot overwrite the running normal build.
- START retains the OS-held operation lock, service ownership, health checks and safe reuse. Managed dev servers can be replaced gracefully; non-loopback listeners fail explicitly. The production HTTP process has the authenticated local shutdown channel. STOP never kills arbitrary Node processes.
- START/STATUS check the installed Tailscale CLI at its Windows installation path, the exact Serve proxy, HTTPS configuration, disabled Funnel and the actual HTTPS HotelOS response. Missing/mismatched Serve produces a partial/failure result, not an all-ready remote claim. Existing Serve configuration was already correct and was not reset.

Tailscale recommends loopback backends to prevent direct network callers spoofing proxy identity headers. HotelOS additionally retains its own login and permissions; Tailscale identity is not an authentication bypass. [Tailscale Serve documentation](https://tailscale.com/docs/features/tailscale-serve).

## Actual verification results

| Check | Result and scope |
| --- | --- |
| Lint | `npm.cmd run lint`: passed, zero errors/warnings |
| Typecheck | `npm.cmd run typecheck`: passed across all workspaces and tooling |
| Production build | `HOTELOS_BUILD_DIR=.next-e2e npm.cmd run build`: all workspaces passed; normal START separately built `.next-hotelos` successfully |
| Native regression | `npm.cmd test`: **254 passed in 10 files**, disposable PostgreSQL databases |
| Browser regression | **11 passed**, including the previous 10 operational workflows and the new dual-origin TLS acceptance test; disposable PostgreSQL only |
| Startup core | **38 passed**: ownership, conflicts, readiness failures, serialization, logs, remote partial result and managed dev replacement |
| Actual Nest/runner | **1 passed**, isolated port; existing live record identities retained |
| Actual Next shutdown | **2 passed**, development and production servers on isolated ports, authenticated cooperative stop |
| Bot/worker lifecycle | **5 passed**, actual entry/control/leases with simulated Telegram and worker transport, including a 31-second idle long poll |
| Real Redis scheduler gate | **1 passed** with explicitly supplied `TEST_REDIS_URL`; a uniquely named test queue, not the production automation queue |
| Live localhost and real Tailscale HTTPS | Both rendered complete login forms in headless Edge; same-origin session requests; no WebSocket connections and no page exceptions in production |
| Live protected routes | Both real origins returned 401 for unauthenticated session/rooms, 404 for internal worker and Swagger proxy requests |
| Local HTTP + simulated remote HTTPS auth/PDF | Real production Next + Nest + disposable PostgreSQL + loopback TLS reverse proxy: login, Secure cookie behavior, rooms, missing-CSRF rejection, logout/revocation, immutable PDF bytes prefix and download/checksum headers passed |
| Live Serve | Exact `javlonbee.tail410de4.ts.net:443` proxy to `http://127.0.0.1:3000`; Funnel disabled, tailnet-only |
| Live listeners | API 3001, web 3000, PostgreSQL 5432, Redis 6379 all on `127.0.0.1` after activation |
| Shared Wi-Fi address, host-side probe | TCP connections to the host's WiFi IPv4 on all four raw ports failed. This is a host-side check, not a second physical-device test |
| Live graceful STOP/restart | Managed bot/worker, production web, API and the two containers stopped safely; records/volumes retained. Windows PowerShell 5.1 wrapper also exercised |
| Live duplicate START | Concurrent starts returned 0 and 2 (operation already in progress); another repeated START returned 0. API/web/bot PIDs stayed identical; no duplicate poller or worker launched |
| Live Telegram | `getMe` succeeded, no webhook configured; after transport correction actual polling connected and worker reported ready with no job failures |
| Database preservation | Ordered ID hashes before/after restart matched for Room (22), Guest (5), Stay (13), Payment (3), Document (0). No hotel fixture records were created in the real database |

The TLS acceptance proxy is **simulated Tailscale**, bound only to loopback on 3443 with public TEST-only certificate/key material in `tests/support/tls`. Browser DNS mapping and certificate verification exceptions apply only to that test browser. Real Tailscale browser checks used the real HTTPS certificate with normal verification. No real private TLS keys were read or exported.

Initial verification failures were addressed: the fixture's Node request context did not use Chromium's DNS override, so HTTPS assertions now execute real browser fetches; standalone PDF fixtures now supply their own disposable hotel profile; the long-poll mock now correctly handles immediate stop acknowledgement and already-aborted signals. The original bot readiness failure was correctly reported as failed, then reproduced/fixed through the deadline correction. An initial Redis test invocation lacked its explicit test URL and did not execute tests; the explicit-URL rerun passed. The final Windows PowerShell 5.1 STOP, START and STATUS all returned 0, with Telegram connected and worker ready.

Evidence generated locally (ignored by Git): `.test-db/tailscale-review/local-before.png`, `remote-before.png`, `local-production.png`, `remote-production.png`, `live-production.json`, `safety.json`, `start-reuse.json`; sanitized operational logs under `logs/`. Browser regression artifacts are disposable and subsequent runs can replace them.

## Preservation and schedule discrepancy

No real database reset, seed, migration, administrator recreation, password/token change or volume deletion was performed. The only local `.env` addition was the non-secret browser-origin list. Existing Desktop shortcuts remain in place; Windows autostart was not enabled. Firewall, Wi-Fi profile, router configuration and Funnel were not changed. Docker Desktop was not shut down.

**Schedule discrepancy requiring a separate business decision:** this attachment describes breakfast at 04:00 and cleaning at 08:00, but the existing implementation/configuration and previous Telegram requirement schedule **both at 04:00 Asia/Tashkent**. This integration preserves those existing schedules and scheduler IDs. It does not claim cleaning at 08:00 is implemented. Changing the cleaning hour should be an explicit follow-up decision, not a hidden remote-access change.

## Modified files

- `apps/api/src/browser-origins.ts` (new), `security.ts`, `auth.ts`, `app.ts`, `main.ts`: exact origins, cookies, loopback/proxy trust.
- `apps/web/next.config.ts`, `src/app/api/[...path]/route.ts`, `package.json`: dev-origin restriction, scoped proxy, mutation Host matching, loopback defaults.
- `apps/bot/src/bot.ts`, `main.ts`: HTTP/long-poll deadline correction only.
- `scripts/windows/runner.mjs`, `manager.mjs`, `web-control.cjs`, `tailscale.mjs` (new): normal production launch, build/error handling, safe ownership, private HTTPS readiness/status.
- Root `package.json`, `.gitignore`, `.env.example`, local ignored `.env`, `docker-compose.yml`: runtime command/config and container-compatible bindings; no new package dependencies.
- `tests/api.test.ts`, `tests/browser-origins.test.ts` (new), `tests/e2e-server.ts`, `tests/e2e/tailscale.spec.ts` (new), `tests/support/tls/*` (new), `tests/startup/manager.test.mjs`, `web.integration.mjs`, `bot.integration.mjs`: actual and isolated regression coverage.
- `README.md`, `docs/WINDOWS-STARTUP.md`, this report: current operating instructions and evidence.

## Connecting additional employee computers

1. The tailnet administrator invites only authorized staff identities. Install Tailscale on the staff computer and sign in to the same approved tailnet. Do not enroll hotel guest devices or distribute reusable enrollment secrets.
2. If device approval is enabled, an administrator reviews and approves that device in the Machines page. Pending devices cannot communicate until approved. This setting and the live device roster were **not changed or audited** by this implementation. [Device approval documentation](https://tailscale.com/docs/features/access-control/device-management/device-approval).
3. The administrator reviews the **entire** tailnet policy. Restrict HotelOS access to approved staff identities/devices and this server's TCP 443. Remove/restrict broader rules that would also grant access; adding one narrow rule does not remove existing broad access. Do not grant raw 3000/3001/5432/6379, subnet routing or Funnel for this workflow. Grants are Tailscale's recommended policy mechanism. No live policy modification was made because staff membership and the existing policy were not available for review. [Access-control documentation](https://tailscale.com/docs/features/access-control).
4. With Tailscale connected, open **https://javlonbee.tail410de4.ts.net** and use the employee's existing HotelOS account. Keep the host PC powered on and HotelOS started. HotelOS roles still limit application actions.
5. Revoke lost/retired devices and departing employees in the tailnet and HotelOS account management. Maintain normal OS and identity-provider security.

## Normal operation and remaining acceptance

Double-click **HotelOS — Ishga tushirish**. START checks Docker/services, builds production web if starting it, starts exactly one configured bot/worker, verifies readiness, and opens **http://localhost:3000**. An already healthy production instance is reused. Other authorized computers use the HTTPS URL. Use **STATUS-HOTELOS.bat** for current state and **HotelOS — To‘xtatish** for safe shutdown. After source/config updates, STOP then START to rebuild/reload. Do not launch development terminals alongside normal operation. Development is separately available via `npm.cmd run dev:web`.

Physical-device acceptance remains open: from a second authorized staff computer, verify the real HTTPS login/logout, rooms and an existing legitimate PDF; disconnect Tailscale and verify access is unavailable. From an unjoined guest Wi-Fi device, verify raw host ports 3000/3001/5432/6379 are unreachable. Tailnet administrator review of employee grants and device approval remains necessary. Real hotel account login/PDF issuance was not automated; business mutations were confined to fixtures. Docker Desktop cold-engine startup was not forced in this task; the existing simulated cold-start gate passes, while live restart used an already running Engine. No claim of second-device, real scheduled-time delivery, or live tailnet-policy audit is made.
