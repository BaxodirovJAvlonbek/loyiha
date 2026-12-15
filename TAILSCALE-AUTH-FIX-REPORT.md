# HotelOS Tailscale authentication investigation

Date: **2026-12-14, Asia/Tashkent**. Project: `D:\bmi\loyiha`.

**Status: diagnostic fixes are implemented and deployed; the reported existing-account remote login is NOT yet verified fixed. Private owner entry is required for the final paired live login check. No administrator password was requested, read from a password manager, changed, or reset.**

## Confirmed findings and limits

The previous `TAILSCALE-INTEGRATION-REPORT.md` was read before changes. It correctly distinguished real unauthenticated Serve checks from simulated TLS authentication. That simulated success did not establish real production administrator login.

The reported failure is reproducible in the owner's actual Chrome Tailscale tab. Its existing entered form was submitted once without extracting or logging its credentials. The live API recorded:

```json
{
  "requestId": "373c2efa-3b31-4553-be47-bd6f5b55adbd",
  "origin": "https://javlonbee.tail410de4.ts.net",
  "stage": "verification",
  "classification": "password_rejected",
  "status": 401
}
```

This means username validation and account lookup completed, the account was active, and Argon2 returned a password mismatch. It was **not** an Origin/Host/CSRF rejection, unavailable API, failed database lookup, broken password hash, cookie failure or failed session creation: execution had not reached session creation. This identifies the exact rejection stage. It does **not** establish why the reported local/remote credentials differ in outcome, or prove that the owner's newly re-entered credentials have been tested. An existing signed-in local page is a valid session observation; it is not a fresh local password verification.

Controlled real live POSTs containing identical deliberately invalid fixture credentials were sent to localhost and the actual Serve HTTPS URL, with normal TLS verification. Both returned 401, no session cookie, distinct request IDs and the **same** API instance:

| Origin | Request ID | API instance |
| --- | --- | --- |
| `http://localhost:3000` | `1fd5a153-6ec6-4526-b41b-a8aca4d09420` | `9c41340d-65f3-45ee-9aa8-6613a8fa176a` |
| `https://javlonbee.tail410de4.ts.net` | `617c5566-a93d-4ff0-82c9-aa79b94396aa` | `9c41340d-65f3-45ee-9aa8-6613a8fa176a` |

The instance matched the authenticated, local-only API runtime channel. Both went through the same AuthController and injected Database singleton. Database construction has one configured connection string and no origin/hostname-dependent database selection. No second API/database routing was observed. Neither database names/credentials nor password-derived fingerprints were logged.

## Request lifecycle reviewed

1. The same login form and schema render on both origins. React Hook Form sends the entered values through the shared API client. No origin-dependent credential transformation was found.
2. The client uses relative `/api/auth/login`, `credentials: same-origin`, JSON serialization and application/json. Remote browsers do not contact their own localhost.
3. Tailscale Serve remains HTTPS to `http://127.0.0.1:3000`, tailnet-only, Funnel disabled.
4. The Next route checks the browser controller allowlist, valid segments, mutation Origin/Host match and bounded body size. It forwards content-type/origin/cookie/CSRF only, plus a newly generated non-secret correlation ID. Browser Authorization is not forwarded.
5. The proxy now forwards the exact request bytes. It does not decode/re-encode, trim, normalize or parse a password. Backend HTTP status/message and approved response headers are retained.
6. Nest checks the exact browser-origin allowlist before public login handling. Login remains rate limited; login does not bypass origin checks. Protected mutations still require session, role and CSRF validation.
7. Only usernames are trimmed/lowercased and constrained to the existing ASCII username schema. Passwords are compared as submitted. Account lookup and Argon2 verification are common to both origins.
8. Successful verification creates a database-backed, expiring opaque session and audit record. Cookies remain host-only, HttpOnly, SameSite=Strict, Secure for the validated HTTPS origin. Local HTTP remains explicitly supported. Failed credential verification creates no session.
9. Logout revokes the session and clears its cookie using the validated origin's security attributes. The UI/API client preserves backend error messages/statuses; no generic proxy/security error mapping to the invalid-credentials message was found.

## Reproducible implementation defect fixed

Previously `verify(...).catch(() => false)` converted **every Argon2 verification exception** into invalid credentials. A malformed stored verifier in a disposable database reproduced that false 401. Verification exceptions now produce a sanitized **503** service-unavailable response and `verifier_unavailable` classification. Ordinary mismatches/inactive/missing accounts retain the same generic 401 client response to avoid user enumeration.

This was a real error-classification defect, but the observed owner remote attempt produced `password_rejected`, not `verifier_unavailable`. It is therefore **not claimed as the confirmed cause or resolution of the owner's origin-specific report**. No production stored verifier was modified for testing.

## Safe diagnostics

- Each proxied request receives a new UUID request ID; incoming client correlation headers are not blindly forwarded.
- Login responses carry `X-Request-ID` and a random per-process `X-HotelOS-Auth-Instance`. These are non-secret correlation identifiers, not control credentials, database IDs or authentication grants.
- Server events contain only fixed fields: request ID, allowlisted origin (or `untrusted`), stage, status, safe classification, random instance ID and timestamp. Unknown origins are never echoed into logs.
- No passwords, password hashes, request bodies, usernames, user IDs, cookies, tokens, guest information, raw errors or connection strings are included.
- At most 20 sanitized recent events are kept in memory. They can be read through the **existing authenticated OS-local API runtime channel**; no diagnostic HTTP endpoint was introduced. Normal sanitized API logs receive the same fixed events.
- Wrong credentials, nonexistent/inactive accounts, invalid input, origin rejection, rate limiting and verifier failures remain distinguishable to local support diagnostics while client responses retain their appropriate generic security behavior.

The local evidence file `.test-db/tailscale-auth-review/live-diagnostics.json` contains only these sanitized events and response metadata. It is ignored by Git.

## Verification performed in this task

| Verification | Result / scope |
| --- | --- |
| Native regressions | **261 passed in 12 files**; includes real Prisma/disposable PostgreSQL authentication and proxy byte-preservation tests |
| Lint | `npm.cmd run lint`: passed |
| Typecheck | `npm.cmd run typecheck`: passed after correcting a test-only optional-header type |
| Production build | All workspaces built through `npm.cmd run test:e2e`; `.next-e2e` isolated from the normal application. The production launcher separately rebuilt `.next-hotelos` successfully |
| Startup regression | **38 passed**; authenticated runtime, readiness, duplicate protection, ownership and logging |
| Actual API runner | **1 passed**, real Nest/Windows runner on an isolated port, graceful stop and existing live record identities preserved |
| Browser regressions | **11 passed** in the final run (4.2 minutes), including strengthened simulated TLS login/refresh/session/logout checks and all existing hotel workflows |
| Proxy transport | Exact UTF-8 Unicode/quotes/backslash/whitespace bytes and content type preserved on both origins; malformed UTF-8 preserved rather than rewritten; status and correlation headers retained; cross-host mutation blocked before upstream |
| Native auth | Local/HTTPS-origin login with Unicode, whitespace and escaped characters; same instance, expected cookie flags; sessions, CSRF, logout/revocation, invalid origin/input/credentials and safe 503 classification |
| Real existing local session | Owner's Chrome local tab displayed an authenticated administrator workspace; a fresh password check is pending |
| Real Serve existing form | Reproduced 401 `password_rejected`; valid login **not yet verified** |
| Real Serve invalid-input probe | Actual HTTPS + localhost both rejected deliberately invalid fixture credentials through the same production API instance |
| Network/service preservation | Actual API/web/PostgreSQL/Redis listeners remain `127.0.0.1`; production web, API, Docker services, Telegram polling and worker reported ready after the managed API/web reload |

The browser regression TLS proxy is simulated, not the real Serve login acceptance. The browser fixtures exercise fresh local/HTTPS-origin login, authenticated rooms, page refresh, HttpOnly/Secure/SameSite cookies, missing-CSRF rejection, secure PDF access, logout and unauthorized rejection. They now use Unicode/quotes/backslash/leading/trailing-space passwords and assert the same backend instance on both origins.

An initial fixture experiment included literal CR/LF in an HTML password input; HTML password controls strip those characters, so that fixture could not represent a browser-entered password. The browser fixture was corrected; the direct API/proxy tests still cover those exact transport bytes. This test-only failure is not attributed to the owner's real credentials and no owner's password was inspected for such characters.

## Modified files

- `apps/api/src/auth-diagnostics.ts` — new bounded, sanitized login tracing and instance/correlation identifiers.
- `apps/api/src/auth.ts` — stages and correct 503 handling of verifier exceptions; existing credential verification/security rules preserved.
- `apps/api/src/app.ts` — diagnostics middleware registered before request parsing; exact origins retained.
- `apps/api/src/main.ts` — expose only sanitized recent events through the existing authenticated local runtime channel.
- `apps/web/src/app/api/[...path]/route.ts` — exact byte forwarding, fresh request IDs, approved correlation response headers; scoped proxy restrictions preserved.
- `tests/auth-diagnostics.test.ts`, `tests/auth-proxy.test.ts` — new disposable/fault/transport regression coverage.
- `tests/e2e-server.ts`, `tests/e2e/tailscale.spec.ts` — stronger Unicode-password, instance-identity and refresh coverage in isolated fixtures.
- `TAILSCALE-AUTH-FIX-REPORT.md` — evidence, limits and private owner verification procedure.

No dependency, migration, seed, production account, password, Telegram token, report schedule, tariff, guest record, volume, network policy or startup shortcut change was made. API/web reload used their authenticated graceful management channel. The working bot was not restarted; its polling and worker remained healthy.

## Exact private owner verification steps

1. In the existing **http://localhost:3000** Chrome tab, finish any unsaved form. Click **Chiqish**, then privately enter the intended existing administrator login and password and click **Kirish**. This must be a fresh login, not simply an already signed-in page. Do not send credentials through chat.
2. In **https://javlonbee.tail410de4.ts.net**, privately re-enter that same intended account and click **Kirish**. Avoid saving/replacing any browser password during this test. The remote tab is prepared for handoff.
3. Tell the agent **“Ikkala kirishni tekshirdim”** and whether each succeeded. No password or cookie is needed. The agent can correlate the actual origin/stage/status/instance from local diagnostics.
4. After successful real HTTPS login, verify **Xonalar**, refresh the page and confirm the session remains valid. Then click **Chiqish** and confirm the login form returns. The agent will verify unauthorized responses and correlate session/logout behavior without exporting the cookie.

**Remaining gate:** successful real Tailscale login, session retrieval, room dashboard, refresh and logout using privately entered existing credentials. No live temporary account was provisioned and no authentication bypass or new provisioning mechanism was added. If a temporary account is later required, it must use existing administrator account management with appropriate approval and be deactivated/revoked afterward. The issue must not be marked fixed until that live gate passes and this report is updated.
