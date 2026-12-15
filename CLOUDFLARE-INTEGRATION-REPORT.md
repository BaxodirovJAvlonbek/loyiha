# HotelOS protected Quick Tunnel demo

## Current outcome — 2026-12-15 (Asia/Tashkent)

**Investigation confirmed; sustained protected remote use remains blocked by Cloudflare.** Real approved-email authentication, HotelOS login, the 22-room dashboard, reload/session restoration and logout were exercised successfully through the actual public HTTPS URL. These checks were deliberately completed inside the very short Cloudflare session. They do **not** establish a usable long-running remote session or a completed Windows 7 acceptance test.

Current protected URL: **https://investments-rapids-the-conservation.trycloudflare.com**. Credentials remain in ACL-protected `D:\bmi\loyiha\.hotelos-demo\DEMO-LOGIN.txt` (username `demo_reception`). The existing password is valid; no reset was necessary.

### Confirmed rejecting layer and root cause

Chrome Network captured a successful **303** callback at `2026-12-14T19:49:54Z` (15 December 00:49:54 local). Its actual response set `__Host-cloudflared-qt-auth-session` with Secure, HttpOnly, SameSite=Lax, Path=/ and expiration **19:50:02Z**: only **8 seconds** later. Only timestamps and fixed attributes are reproduced here. The signed broker assertion's decoded timing fields corroborated the same deadline:

| Timing field | UTC value |
| --- | --- |
| Assertion `iat` | 2026-12-14 19:49:54 |
| Assertion `exp` | 2026-12-14 19:50:02 |
| Broker `identity_exp` | 2026-12-14 19:50:02 |

After expiry, the actual same-origin login POST returned **401 text/plain Unauthorized** without an origin request ID/authentication event, and the root GET returned to Cloudflare email authentication. This explains the empty cookie store and the original JSON parser error: the email exchange succeeded, but the edge session expired before ordinary application use. Fresh credentials are not the remedy. This was reproduced on Windows 11 Chrome, so the issue is not exclusive to the Windows 7 browser.

The installed cloudflared 2026.12.0 correctly bounds its session by the broker identity deadline. Extending that deadline locally would override the upstream authorization lifetime and was not done. [Installed-version session implementation](https://raw.githubusercontent.com/cloudflare/cloudflared/2026.12.0/quicktunnelauth/session.go). The same short-session behavior is reported in the still-open [upstream issue #1752](https://github.com/cloudflare/cloudflared/issues/1752). The issue corroborates our measured result; it is not substituted for local evidence. The installed CLI advertises no supported Quick Tunnel identity-lifetime override. A durable resolution requires a provider-side broker correction or a separately authorized alternative protected deployment; this report does not claim a supported local fix exists.

### Real HTTPS verification, not localhost or simulated responses

The browser used the approved mailbox and matched each fresh code to the exact current challenge without replaying an old email flow. All operations below used normal browser controls on the public HTTPS origin; the database remained the isolated synthetic demo.

| Operation | Actual result |
| --- | --- |
| Approved Cloudflare email/PIN | Completed; successful callback 303 and app credentials page. |
| Existing `demo_reception` login | Success; Nest recorded HTTPS-origin login **201** at `19:54:48.986Z` and `19:56:01.804Z`. |
| Dashboard / rooms | Actual browser table rendered **22 rooms** in the second run, 5,982 ms after clicking Verify. |
| Immediate reload / session restoration | Restored the authenticated dashboard and **22 rendered rooms**, 7,652 ms after Verify; no credentials re-entered. |
| Logout | Returned to the HotelOS credentials form, 8,343 ms after Verify in that run. |
| Later top-level reload | Returned to the Cloudflare email challenge after its short identity deadline. Durable usability **failed**. |
| Physical Windows 7 / Chrome 109 workflow | **Not verified by this Windows 11 run**. Owner previously confirmed the protected page opens. |
| Unauthorized identity | No new claim of identity-level denial; current anonymous access still requires Cloudflare email authentication. |

The initial timed run observed its room count too early (0 rows before the asynchronous fetch completed); it was not counted as a room pass. The second run explicitly waited for table rows and asserted 22 before and after reload.

### Tunnel restoration and production preservation

At this session's start, the former `incurred-potatoes-stolen-psychology` tunnel had **0** HA connections, DNS lookup failed and a TLS-verified edge probe returned **530**. Local demo API/database health was 200. Internet/Cloudflare port reachability recovered, but that old tunnel remained unusable. Only the demo was safely stopped/restarted, retaining its existing volume and password. The replacement URL above was discovered automatically with email protection enabled from creation. Normal DNS subsequently resolved it and the actual browser HTTPS test ran without a DNS setting change or certificate exception.

Production API/web/bot remained the same managed processes: **5124 / 5640 / 17844**. No production database/password operation, Tailscale configuration change, Telegram restart, shortcut change or unprotected tunnel was introduced. The demo bot and worker remain disabled.

Current regression run: **25 passed, 0 failed** across client errors, browser recovery, ES2018 compatibility, gateway isolation/origin/CSRF forwarding, protected connector arguments, DB connection guards and Windows Job ownership. **Lint and all workspace/tool typechecks passed** (exit 0). The local DB/browser harness was not rerun because it requires occupying the live demo's ports and restarting the now-inspected connector; its prior 26-test full-suite pass is historical below. No new application/business-logic patch was made to conceal this external authorization expiry.

### Instructions and remaining acceptance

Use the current URL from `.hotelos-demo/URL.txt`, complete the fresh Cloudflare challenge in the same browser/profile and use only the private demo account file. Start at `/`, never an old callback URL. Avoid interpreting a visible credentials page as proof that the Cloudflare identity will remain valid. Until the broker expiry defect is corrected, this protected Quick Tunnel is **not approved for routine demonstration use**. Production localhost/Tailscale access stays separate.

After an upstream supported fix: repeat approved email/PIN, login, 22-room render, reload, a session check after several minutes and logout over actual HTTPS, then perform the physical Windows 7 / Chrome 109/PDF acceptance run. No complete/sustained success is claimed while those fail or remain unverified.

## Historical investigation — 2026-12-14 (superseded by measured expiry above)

### Live browser reproduction after owner email verification

The owner completed the approved-email challenge in the controlled Windows 11 Chrome tab. The actual current HTTPS root displayed the HotelOS DEMO credentials form. Entering the existing private `demo_reception` password through the normal UI produced the Cloudflare reauthentication panel rather than a room dashboard. A second fresh email verification followed by an immediate normal login submission reproduced the same failure. No new public-origin POST login event appeared in the current demo API's authenticated local diagnostics. Reloading the root also returned to the Cloudflare broker. Thus **the real remote failure is reproduced before Nest authentication**, not resolved by the previous JSON-handling patch. A valid password locally is not being presented as a successful remote login.

Server UTC and the live Cloudflare response Date matched at `2026-12-14T16:16:25Z`, excluding material server/edge clock skew in this run. The exact cookie rejection reason is not yet proven. With the owner's permission the minimized demo Chrome window was restored using the browser's window management API. Application storage showed **zero cookies** for the exact tunnel hostname, with an empty filter and the issue-only filter unchecked. This confirms no persisted edge session cookie was available at that inspection, but does not by itself distinguish failed storage, expiry or later removal. A fresh Network capture with **Keep log checked** and DevTools left open was prepared to inspect callback Set-Cookie acceptance without recording secret values; the newest approved-email code is pending. The existing connector URL and all security controls were retained. Dashboard, rooms, persistent remote session and remote logout remain **unverified** until this edge-session failure is corrected.

**NOT RESOLVED / remote success not yet verified.** The owner reports that the real Windows 7 / Chrome 109 device still fails after email verification. Prior local passes and response handling changes do not establish a working remote login.

At this follow-up inspection, the current managed demo API's in-memory login diagnostics contained **no login attempts**, and persistent sanitized auth entries contained no new public-origin credential rejection for this process. Consequently the reported attempt cannot currently be attributed to a HotelOS password error. This absence also does not prove which cookie failed on the physical device: the precise failing request still needs to be observed after a fresh live email/PIN exchange.

The protected credentials file matches the private demo configuration. Its current password authenticated the existing `demo_reception` account at `2026-12-14T16:07:15.813Z` (21:07 Asia/Tashkent): login **201**, session **200**, logout **201**. The account is active with role **RECEPTIONIST**. No password reset was necessary or performed. ACL inspection showed access limited to SYSTEM and the installation owner's Windows account; no general Users/Everyone grant was present. The password, session cookie and CSRF values were not printed.

The live URL remains **https://incurred-potatoes-stolen-psychology.trycloudflare.com**; the connector was not restarted during this follow-up. A real browser navigation reached the Cloudflare Access broker and requested a code for the approved email. Completing that private code exchange is required before inspecting the real HTTPS login/dashboard/rooms/reload/logout result. Those remote checks remain pending, not passed. Production API/web/bot PIDs at inspection remained 5124 / 5640 / 17844. No production database or password operation was performed.

Credentials: `.hotelos-demo/DEMO-LOGIN.txt` on the server, not served over HTTP. Start from the current root URL in the same browser/profile, complete the newly generated email flow, then enter these existing demo credentials. Do not reuse an old callback URL or a previous tunnel's page. Retain the page's exact visible failure and the attempt time if it fails so the backend diagnostics can be correlated without sharing secrets.

## Authentication incident fix — 2026-12-14

**Confirmed:** the public login POST returned HTTP **401**, `text/plain; charset=utf-8`, body `Unauthorized`. It lacked the origin request ID and did not create a Nest authentication diagnostic event. A GET was redirected to Cloudflare email authentication. This rejection originates in the **cloudflared protected Quick Tunnel handler before origin selection**, not the HotelOS password validator. The existing demo account succeeded through the local demo gateway: login 201 JSON, session 200, rooms 200 (22 rooms), logout 201. No password/cookie value was logged.

The connector's implemented behavior is to reject unsafe requests without a valid Quick Tunnel session with a plain-text 401; safe navigation can initiate email authentication. [cloudflared 2026.12.0 handler](https://raw.githubusercontent.com/cloudflare/cloudflared/2026.12.0/quicktunnelauth/handler.go). This is the protected Quick Tunnel's authentication layer, rather than a Nest JSON response.

The client incorrectly parsed every response as JSON and treated every initial session-check error as an ordinary HotelOS login. A missing/expired edge session could therefore leave the credentials form visible and then produce the reported JSON parser exception. The precise reason the physical Windows 7 browser lacked a valid edge session remains unconfirmed; its cookie store was not inspected. A sanitized connector event at `2026-12-14T15:25:42Z` reported **zero authentication-state cookies at the callback**. This supports an incomplete callback attempt, but does not prove the state cookie should accompany API calls.

Cookie layers remain separate:

- Cloudflare's temporary callback state cookie is Secure/HttpOnly/SameSite=None and callback-path scoped; it is required on the callback, not `/api`.
- `__Host-cloudflared-qt-auth-session` is host-only, Secure/HttpOnly/SameSite=Lax, Path=/, with bounded lifetime and a connector-specific signature. The connector validates it and removes it before forwarding. [Session implementation](https://raw.githubusercontent.com/cloudflare/cloudflared/2026.12.0/quicktunnelauth/session.go).
- `hotelos_demo_session` remains host-only, HttpOnly, SameSite=Strict, Secure on HTTPS, with backend expiry/revocation and CSRF checks. Only this demo cookie reaches Nest; production and edge cookies are filtered.

Implemented fixes:

- Added a Chrome 109 compatible classic API helper which checks status/content type before parsing, gives meaningful Uzbek errors for plain 401/403, malformed JSON, server failures and connectivity errors, and distinguishes backend JSON credential/session errors.
- Fetch keeps same-origin credentials and uses manual redirects. An edge redirect/rejection displays **Email orqali qayta tasdiqlash**, a top-level GET to `/`, allowing a fresh Cloudflare cookie/PIN flow. It clears the password and never replays a credential POST. No cookie is forged or exposed to JavaScript.
- Initial edge/network failures no longer silently become a normal credentials screen. **Qayta tekshirish** can recover a valid session and hides the recovery panel.
- The gateway tags origin responses with a fixed non-secret marker. Fixed, whitelisted client assets are read from disk with no-store instead of cached in memory, allowing future client fixes without a connector restart. Secret/config paths remain inaccessible.
- No wildcard CORS, CSRF exception, authentication bypass, production migration, password change, production service restart or Telegram polling instance was introduced.

Deployment required one demo-only restart because the previous manager cached assets in memory and owned the connector in its Windows Job. Keeping that connector while replacing its owner was not safely supported. The historical URL below may change; the current verified URL is recorded in `.hotelos-demo/URL.txt` and the deployment result below. Production startup shortcuts and Tailscale configuration were preserved.

Actual regression results after the final client correction:

| Check | Result and scope |
| --- | --- |
| `npm.cmd run test:demo` | 26 passed, 0 failed. Real local demo account login, 22-room dashboard, synthetic registration, reload/session restore, PDF download, rejected missing-CSRF mutation, logout and unauthenticated access after logout. Production managed process IDs unchanged. |
| Browser edge-failure recovery | Passed on Windows 11 Edge: mocked plain 401 and redirect, no JSON parser error, password cleared, no broker XHR or automatic POST replay, top-level reauthentication link and successful retry recovery. This is not an approved-email live Cloudflare login. |
| Cookie/origin isolation | Passed: exact Host/Origin, preserved CSRF, production/Cloudflare cookie filtering, demo cookie separation, production cookie unchanged after demo logout. |
| Syntax/security | ES2018 parse/feature audit passed; private paths, closed origin gate, protected connector arguments, demo DB guard and Windows Job ownership tests passed. |
| `npm.cmd test` | 261 tests passed across 12 files. Existing pg concurrent-query deprecation warnings remain; no test failed. |
| `npm.cmd run lint` / `npm.cmd run typecheck` | Both passed. |

Remaining manual acceptance: on the physical Windows 7 / Chrome 109 device open the current URL as a fresh top-level navigation, complete email/PIN privately with `oromhotel44@gmail.com`, then use the private demo credentials. Confirm rooms/dashboard, reload/session restoration, PDF and logout. Also verify an actually unauthorized identity is denied without access to the app. The user confirmed the protected login page opens on that machine; the post-PIN complete workflow is **not claimed verified** here. Do not share PINs, passwords or cookie values. If callback state fails again, start from the root URL in the same browser profile rather than reusing an old callback URL.

### Historical deployment verification — replaced URL

Current protected URL after the demo-only deployment: **https://incurred-potatoes-stolen-psychology.trycloudflare.com**. The previous `legislative-huge-surrounding-bring` URL is historical and was replaced by Quick Tunnel provisioning.

- Managed demo state ready; connector healthy/protected; demo Telegram and worker disabled. Startup initially used the isolated DNS fallback; a subsequent normal-DNS HTTPS probe succeeded (`dnsFallback=false`), with anonymous GET **302** to the validated email authentication endpoint.
- Actual public POST `/api/auth/login` without an edge session still returns **401 text/plain**, no origin marker: protection is enforced. This real response was passed through the new client helper and produced `CLOUDFLARE_REAUTH`, with no JSON parser exception.
- The running gateway serves the new `/demo-api.js` byte-for-byte from disk, with the origin marker and `Cache-Control: no-store`.
- Final production status: PostgreSQL/Redis healthy, API/web ready, Telegram connected and worker ready. Production managed PIDs were unchanged by the real demo browser acceptance test.
- The approved-email live remote login remains a manual acceptance step; neither the anonymous protection probe nor local login is presented as successful Cloudflare PIN authentication.

Verified on **2026-12-14 (Asia/Tashkent)** in `D:\bmi\loyiha`.

Historical baseline: the isolated demo started through the protected tunnel and local functional/security tests passed. At that earlier point approved-email PIN completion and physical Windows 7 / Chrome 109 acceptance were pending. **The current measured HTTPS results and remaining provider blocker are recorded at the top of this report.**

Historical URL, no longer current: **https://incurred-potatoes-stolen-psychology.trycloudflare.com**. Use `.hotelos-demo/URL.txt` or the current result at the top of this report.

## Architecture and isolation

```text
approved email + Cloudflare PIN
          |
protected Quick Tunnel --allowed-mail oromhotel44@gmail.com
          |
127.0.0.1:8089 — classic HotelOS DEMO UI + scoped same-origin proxy
          |
127.0.0.1:3301 — existing Nest HotelOS API in guarded demo mode
          |
127.0.0.1:55432 — hotelos-demo PostgreSQL container / database / volume
```

- Separate Compose project **hotelos-demo**, database/user **hotelos_demo**, volume **hotelos-demo_postgres_data**. Existing **hotel-os** resources and the old 8088 test server are not reused or stopped.
- Demo database validation rejects any connection using the production port, another hostname/database/user or additional connection options. Validation runs before the API connects and before synthetic bootstrap.
- The launcher does not load production `.env`. Child environments use an explicit system-variable allowlist, a new demo connection/password, exact demo origins and an empty dotenv file. Production database credentials, Telegram tokens, worker secrets, Redis URL, tunnel tokens and NODE_OPTIONS are not inherited.
- First startup applies migrations **only to the guarded demo database**, seeds its inventory and creates synthetic fixtures. An installation marker must match the private config. Subsequent startup preserves records/passwords. An unmarked non-empty database is refused; there is no automatic reset.
- Initial fixtures: 22 rooms, five fictional guests with **DEMO** passport series, two active stays, one fictional payment and one issued synthetic PDF. Acceptance runs added further explicitly synthetic guests. At the verified restart there were 22 rooms, 8 synthetic guests, 2 stays, 1 payment and 1 PDF. Every demo guest had the DEMO passport series.
- The browser account is **demo_reception**, role **RECEPTIONIST**. Its unique generated password stays in ACL-protected `.hotelos-demo/DEMO-LOGIN.txt`; it is not printed in logs or embedded in public assets. The bootstrap administrator password is separate and private. No production administrator/password was changed.
- A distinct **hotelos_demo_session** cookie prevents local demo login/logout from replacing the production **hotelos_session** cookie. The demo gateway forwards only its own cookie; production cookies and Cloudflare authorization cookies are not passed to Nest.
- No Redis, Telegram bot, BullMQ worker or scheduled sender starts in the demo. Internal worker API requests are explicitly forbidden in demo mode, and the bot entry point refuses demo mode even if someone supplies a token. Existing production schedules and tokens are unchanged.

The classic demo intentionally covers login/session/logout, rooms, synthetic guest registration, active stays and issued PDF viewing/download. It does not port every production administration/checkout/housekeeping screen to an old browser. The full production UI remains available through its existing supported localhost/Tailscale setup.

## Chrome 109 investigation

The installed production frontend uses Next.js 16 and Tailwind CSS 4. Both document Chrome **111+** as their support floor, so merely changing a user-agent or claiming the existing build supports Chrome 109 would be insufficient. Production dependencies/configuration were preserved. The demo instead uses a separate classic interface under `apps/demo-web`, backed by the actual HotelOS API. [Next browser support](https://nextjs.org/docs/architecture/supported-browsers), [Tailwind compatibility](https://tailwindcss.com/docs/compatibility).

The demo has no React hydration, HMR, module loader, Tailwind runtime, external CDN assets or modern CSS color/property dependencies. Its script parses as ES2018; it uses fetch, ordinary JSON, FormData, DOM events, Intl and classic deferred scripts. Layout uses established flex/grid CSS. Tests reject known later APIs/CSS such as toSorted, Object.groupBy, Promise.withResolvers, color-mix, oklch and @property. User data is rendered with textContent, not interpolated HTML.

PDFs are the actual server-rendered immutable HotelOS PDFs, streamed through the same-origin proxy with their MIME, disposition and checksum headers. The demo offers native browser **Ochish** and **Yuklab olish** links rather than relying on a newer viewer package. A real PDF download was opened with pdf-lib in acceptance tests.

**No Windows 7 device or Chrome 109 executable was available to this agent.** The automated browser engine was Edge/Chromium **159.0.4402.55 on Windows 11**, plus a syntax/feature audit. No user-agent spoof was presented as an old-browser test. Cloudflare's independently hosted email/PIN pages and the physical client's DNS/TLS/PDF viewer also require actual Chrome 109 verification.

## Protected tunnel and origin handling

The installed official-path cloudflared reports **2026.12.0** and advertises `--allowed-mail`. Every managed creation uses the exact approved email from the first command; no public/unprotected creation or fallback path exists. The connector uses encrypted HTTP/2 transport, IPv4 and a dedicated loopback metrics endpoint on **20389**.

Startup keeps the origin gate closed, starts the independent database and synthetic bootstrap, then launches the protected connector. It discovers and validates exactly one canonical `https://<generated>.trycloudflare.com` origin. It requires a live cloudflared connection and the actual Cloudflare authentication redirect before starting the demo API and opening the origin. A nonce probe detects if anonymous traffic ever reaches the closed origin; that condition aborts startup.

The observed Quick Tunnel authentication redirect is **https://login.trycloudflare.com/authorize**; subsequent browser navigation reaches Cloudflare's Quick Tunnels Access broker. The redirect validator is exact, not a broad destination wildcard. Anonymous traffic is redirected to authentication rather than receiving the demo app.

Only the discovered current HTTPS origin and the exact loopback demo origins enter WEB_ORIGINS. On restart the previous tunnel origin returned **403**. No wildcard CORS, disabled CSRF or forwarded-proto trust exception was added. The gateway checks Origin/Host on mutations, limits body size, preserves bytes and permits only selected browser controller roots/methods. Internal, user-administration, settings, Swagger and unknown proxy roots are denied. API database-backed sessions, rate limits, roles, eight-hour expiry/revocation, CSRF, HttpOnly and SameSite=Strict remain active; HTTPS login sets Secure.

Windows DNS initially did not resolve some fresh generated hosts. Readiness has a per-process Cloudflare DNS fallback: it resolves the exact host, or the zone's published Cloudflare edge during NXDOMAIN propagation, and uses the **original exact SNI/Host with normal certificate verification**. It does not change OS/browser DNS, disable TLS checks or broaden allowed origins. The final running instance completed readiness with **dnsFallback=false**. Client DNS availability remains part of physical-device acceptance.

Cloudflare documents protected Quick Tunnels as a free temporary sharing mechanism requiring no Cloudflare account/domain; approved visitors authenticate by email PIN. The process lifetime controls access. [Quick Tunnel documentation](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

## Startup, ownership and shutdown

- **START-HOTELOS-DEMO.bat** invokes Windows PowerShell 5.1 and a hidden supervisor. Docker Desktop is checked/started outside the demo's process Job, so stopping the Job cannot terminate Docker Desktop or unrelated containers.
- An authenticated local control channel and OS-held lifecycle lock prevent multiple demo daemons. Repeated live START calls reused the same API/manager PIDs and URL without creating another connector.
- A Windows Job with kill-on-close owns only the daemon's descendants. Normal shutdown closes the public gate/owned connector first, cooperatively closes the demo API, closes the gateway and stops only the verified demo PostgreSQL container. Remaining demo CLI descendants are bounded by the Job. No process-name-wide Node kill or arbitrary PID adoption is used.
- **STOP-HOTELOS-DEMO.bat** preserves the synthetic database volume. No compose down -v, production reset, password modification or real seed operation occurs. The existing production desktop shortcuts and Tailscale Serve configuration remain in place.
- Startup errors are reported as errors. Unsupported protection flags, port/volume ownership conflicts, invalid origins, missing readiness and Cloudflare rejection never trigger unprotected fallback. A stale status file cannot claim that an absent daemon is ready.
- The private `.hotelos-demo` directory is Git/Docker-build excluded and restricted to the current Windows user and SYSTEM. Gateway static routes cannot serve its files. API/startup logs are separate and sanitized. Passwords, raw auth bodies, cookies, tokens and production records are not logged.

## Actual results

| Test | Actual result and scope |
| --- | --- |
| Native HotelOS regressions | **261 passed / 12 files**, disposable PostgreSQL |
| Existing HotelOS browser regressions | **11 passed**; unchanged production UI/API workflows in isolated test fixtures |
| New demo suite | **15 passed**: URL/DB/env isolation, protected flags, exact redirect, gateway security, secret-path/cookie isolation, limits, ES2018/CSS audit, disabled bot, Windows Job and actual local demo browser workflow |
| Existing startup core | **38 passed** |
| Actual Windows API runner | **1 passed**, graceful control with unchanged existing production record IDs |
| Lint / typecheck | Both passed |
| Production build | All workspaces passed, isolated `.next-e2e` output; running production frontend was not rebuilt/restarted |
| Demo local browser | Real demo database/API/gateway: invalid login rejected, valid login, 22 rooms, guest registration, refresh retains session, CSRF rejection, PDF download/parse, logout and unauthorized rooms/PDF rejection; zero page errors/HMR sockets |
| Production cookie isolation | Fake production cookie in the test browser survived demo login and logout unchanged; gateway forwarded only the demo cookie |
| Real protected tunnel | Managed tunnel started and was gated by the actual Cloudflare login redirect before demo serving; dedicated metrics showed a live connection |
| New HTTPS origin/cookie | Local forwarded-HTTPS-origin test returned 201 and the unique demo cookie with Secure, HttpOnly and SameSite=Strict. This is a local gateway/header test, **not completed Cloudflare email authentication** |
| Origin rotation | Old tunnel origin rejected with 403 after restart; new exact origin accepted |
| STOP → START / data | Real PowerShell wrapper STOP and START succeeded. Demo ordered-ID hashes/counts for Room/Guest/Stay/Payment/Document stayed identical; the generated URL changed and config updated |
| Repeated live START | Two calls returned 0; manager/API PIDs and active URL stayed unchanged |
| Main installation | Production API/web PIDs stayed 5124/5640; production bot reported connected and worker ready. Demo functional tests assert production PIDs unchanged. No production business data was created/updated |
| Listener checks | Demo web 8089, API 3301, PostgreSQL 55432 and connector metrics 20389 all on 127.0.0.1; production 3000/3001/5432/6379 remain loopback |
| Email gate — anonymous | Actual Cloudflare Access login/code page observed on the real service. One headless browser probe used exact per-browser DNS mappings with normal TLS; it was not a simulated Cloudflare service |
| Unapproved email | `not-authorized@example.invalid` reached a generic code prompt, **not verified access or Forbidden**. No code was supplied and no demo data was received. The owner reported Forbidden in the earlier 8088 experiment; authenticated unapproved-email rejection on this new demo remains a manual check |
| Approved email | Private PIN completion and real remote HotelOS login/refresh/logout remain owner acceptance steps |
| Physical Windows 7 / Chrome 109 | Not executed; manual device test remains open |

Initial failures were corrected rather than labeled complete: the actual Quick Tunnel login redirect differs from managed Access redirects; new-host DNS propagation required bounded probing; signaled Windows child exits require checking signalCode as well as exitCode; failed cleanup must still close the private Job; test HTTP Host overrides needed Node HTTP rather than a fetch implementation that rewrites Host. Cloudflare also returned **429** for one provisioning attempt. That attempt closed the gate/stopped its demo resources; later protected creation succeeded after cooldown. No workaround dropped email protection.

Local evidence (private/ignored): `.hotelos-demo/browser-test.json`, `demo-browser.png`, `restart-test.json`, `duplicate-start-test.json`, `cloudflare-unauthorized-test.json`, `cloudflare-unauthorized.png`, plus `.hotelos-demo/logs/`.

## Operating instructions

On the **Windows 11 server**, double-click `START-HOTELOS-DEMO.bat`. Use its generated URL from `.hotelos-demo/URL.txt`. On the reception PC, open that exact HTTPS URL, enter **oromhotel44@gmail.com**, complete its PIN, then use **demo_reception** with the private demo password from `.hotelos-demo/DEMO-LOGIN.txt`. Do not use a production account. Stop with `STOP-HOTELOS-DEMO.bat`; status is `npm.cmd run demo:status`. Detailed Uzbek instructions are in [docs/DEMO-STARTUP.md](docs/DEMO-STARTUP.md).

For an automated rerun, stop only the demo first, then `npm.cmd run test:demo`. This uses only the isolated database and adds synthetic acceptance records. Do not run the local harness while the live demo owns its ports.

## Limits and security risks

Quick Tunnels have no uptime guarantee, changing hostnames, a 200 in-flight-request limit and no SSE support. Provider-side provisioning rate limits can also temporarily reject startup, as observed. Email authentication needs an interactive browser. This is a demonstration environment, not a replacement production ingress. No credit card, paid plan or purchased domain was added or required. [Cloudflare limitations](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

Google identifies Chrome 109 as the final Windows 7 version; that old platform/browser no longer receives normal current security support. A tunnel does not repair a compromised client or protect a stolen browser session. Use only synthetic data, a unique demo credential and the least-privileged demo account; retrieve the PIN on a supported phone/computer rather than logging Gmail into an obsolete browser. Real hotel operations should stay on a supported OS/browser. [Google Chrome system requirements](https://support.google.com/chrome/a/answer/7100626).

Remaining owner checks: complete the approved email PIN and demo login through the live URL; verify rooms, refresh, PDF open/download and logout on the actual Win7/Chrome109 PC; verify an authenticated different email receives Forbidden and never the demo. A generic emailed-code prompt is not proof of authorization. Confirm actual device DNS/TLS without bypassing certificate warnings. These remaining checks must be recorded before claiming end-to-end old-device compatibility and email-identity acceptance complete.

## Files added/changed

- New `START-HOTELOS-DEMO.bat`, `STOP-HOTELOS-DEMO.bat`.
- New `scripts/demo/`: PowerShell launch/Job supervision, CLI/manager, safety/config guards, edge probe, gateway and synthetic bootstrap.
- New `deploy/demo/compose.yml` and `apps/demo-web/{index.html,demo.js,demo.css}`.
- Guarded demo branches in API `database.ts`, `main.ts`, `security.ts` and bot `main.ts`; production defaults remain unchanged.
- New `tests/demo/*`; startup API fixture copies the added shared guard dependency.
- Root test/status npm scripts, ESLint/tooling scopes, `.gitignore`, `.dockerignore`, README and demo instructions/report. No new package dependency was introduced.
# Alternative transport status — 2026-12-15

Separate ngrok Free integration is implemented locally but not activated or remotely verified. Windows blocked the standalone agent; Store agreements and account prerequisites remain. Existing Cloudflare protection and token expiry are unchanged. See [actual results and limitations](NGROK-INTEGRATION-REPORT.md).

