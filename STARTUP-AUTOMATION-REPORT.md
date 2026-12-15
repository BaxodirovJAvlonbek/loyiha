# HotelOS Windows startup automation

Date: 12 December 2026, Asia/Tashkent. Project: `D:\bmi\loyiha`. Implemented for the existing application, not a replacement deployment. No hotel records, tariffs, passwords, administrator accounts or schema were changed by the startup scripts.

## Delivered files and shortcuts

| File | Purpose |
| --- | --- |
| `START-HOTELOS.bat` | Resolve the adjacent project, run the PowerShell launcher, wait on real readiness, reuse healthy services and open the default browser. |
| `STOP-HOTELOS.bat` | Graceful authenticated application shutdown, then volume-preserving PostgreSQL/Redis service stop. |
| `STATUS-HOTELOS.bat` | Docker, database, API, web, Telegram and worker state; unknown/degraded states are explicit. |
| `INSTALL-HOTELOS-SHORTCUTS.bat` | Idempotent desktop shortcut installation. |
| `ENABLE-HOTELOS-AUTOSTART.bat` | Separate opt-in; requires the user to type `YES`. Not run to enable startup. |
| `DISABLE-HOTELOS-AUTOSTART.bat` | Remove only the matching current-user HotelOS sign-in shortcut. |

Both requested desktop links were actually created and read back through Windows Script Host:

- `C:\Users\kingb\OneDrive\Desktop\HotelOS — Ishga tushirish.lnk` → `D:\bmi\loyiha\START-HOTELOS.bat`.
- `C:\Users\kingb\OneDrive\Desktop\HotelOS — To‘xtatish.lnk` → `D:\bmi\loyiha\STOP-HOTELOS.bat`.

Their targets exist and working directory is the project root. No HotelOS `.ico` was found; the Windows PowerShell application icon is used, with support for a future existing `assets/hotelos.ico`. Windows sign-in startup was checked and remains **disabled**. [Usage, manual fallback and troubleshooting](docs/WINDOWS-STARTUP.md).

## Startup and shutdown design

The batch wrappers use Windows PowerShell 5.1 and derive the root from their own location. PowerShell invokes Node and the installed **npm.cmd**; it does not execute `.env` values as shell commands. New local services run hidden with separate sanitized logs. The existing manual commands are retained. The managed web command is an additional loopback-only `dev:web:local`; the managed API binds to `127.0.0.1` and internal service URLs are local. `.env` is not rewritten.

START serializes with STOP through an OS-held, project-scoped named-pipe mutex. It checks the local Docker context, starts Docker Desktop only when Engine readiness fails, and polls `docker info` for up to 180 seconds. PostgreSQL/Redis are explicitly selected with `compose up -d --no-deps --no-recreate`; no application profile, migration, provision or seed service is started. Container project/working-directory labels and loopback bindings must match before changes are allowed. Container health is required before API startup.

The API must pass its HotelOS identity endpoint and authenticated database readiness. Web must serve the actual HotelOS page. Frontend is started before bot initialization; the browser opens only after web readiness. Final checks repeat API/web/bot health so an earlier successful probe cannot hide a subsequent failure. Core failures, port conflicts, missing control or worker/polling failures never produce an all-ready result. Optional missing bot configuration is explicitly disabled; malformed configured credentials fail clearly.

One combined `BOT_MODE=all` process supplies polling and worker when launched by START. Windows OS-held leases prevent two new polling processes for one token and two workers for the configured Redis resource. Token text is not used as a pipe name or persisted in the registry. Existing stable BullMQ scheduler IDs and 04:00 Asia/Tashkent report schedules remain unchanged. Startup uses the existing scheduler/recovery/delivery behavior and does not send an invented test message.

Application identity is proven through an authenticated named pipe and a random per-launch nonce, project root, role and live PID. State files alone never authorize PID termination. API/web port owners are checked against the runtime identity or verified existing project command. Stale state, PID reuse, wrong nonces and unrelated ports fail safely. Control credentials are under `.hotelos/state/`, protected for the current Windows user and SYSTEM; the ACL was read back and verified. No public shutdown/status endpoint is added.

STOP asks bot/worker, web and API to close, in that order. The bot cancels initialization/polling, drains/closes its worker and queue, and releases its leases. A failed Telegram stop-offset acknowledgment is sanitized and does not prevent local worker cleanup. The API closes Nest and its database connections. The actual Next HTTP child executes Next's own SIGTERM cleanup, rather than killing an arbitrary Node tree. STOP then issues only `compose stop --timeout 30 postgres redis`. Docker Desktop, containers and volumes remain. No production force-kill fallback exists; incomplete app shutdown leaves infrastructure running and reports failure.

## One-time legacy-process handoff

At inspection the owner already had an API, frontend and bot launched from older manual terminals. They have no new authenticated shutdown channel. The bot's relative command line also cannot prove the project root, so the launcher conservatively reports its connection/worker as **UNVERIFIED**. START was exercised against these live services and reused them without starting a second API, web or poller. Two concurrent START operations were exercised; one was rejected by the real OS mutex.

STOP was also exercised in this state. It correctly returned **STOP INCOMPLETE**, refused to kill the manual/unverified processes, and left PostgreSQL/Redis running. This is a deliberate safety result, not proof of a complete live shutdown. The one-time handoff request remains pending: press Ctrl+C in the old API, web and bot terminals, leave Docker Desktop open, then use the new START shortcut. Thereafter the launcher owns and can gracefully stop its services. Mixing old manual commands back in requires another explicit handoff.

## Logs and OUTBOX diagnosis

`logs/` has separate daily API, web, bot and startup files, with UTC timestamps. Existing old terminals cannot be retroactively captured; per-service files start when the new runner launches those services. Logs redact known environment credentials and encoded forms, database/Redis URLs, bearer values, Telegram token patterns and JSON credential fields. Partial oversized lines are discarded to avoid split-token leaks. `.hotelos/` and logs are excluded from Git and Docker images. No raw inspect environment or secret-bearing command is printed.

`HotelOS job failed: OUTBOX` now records allowlisted job type/id, attempt, timestamp, internal operation and a safe classification. Examples: `API_AUTH_REJECTED` (shared secret/stale API), `API_UNAVAILABLE`, `API_HTTP_500`, connection codes, `TELEGRAM_POLLING_CONFLICT`, `TELEGRAM_TOKEN_REJECTED` and `TELEGRAM_NETWORK_ERROR`. Raw exception messages, payloads, claim tokens, headers, recipient IDs and guest data are excluded. The bot's worker-only process, Telegram-authenticated state, successful polling timestamp and worker readiness/errors are distinguishable. A transport failure immediately removes connected status; a stale poll is not considered connected.

The old bot's live OUTBOX failure cause was not inferred without evidence or exposed by reading its secrets. New error classification was verified with controlled failures; the working owner bot was not restarted or sent a test message.

## Executed verification

Environment actually used: Windows, PowerShell **5.1.26100.10248**, Node **v26.13.0**, Docker Engine **29.9.3**. The repository already requires Node ≥22.12; this run does not claim execution on every supported Node version.

| Check | Actual result and scope |
| --- | --- |
| PowerShell 5.1 parser | Zero parser errors; real STATUS/START/STOP/shortcut actions executed through 5.1. |
| Desktop shortcuts | Both created and COM-read back; correct existing targets/working directory. Autostart remains absent. |
| `npm.cmd run test:startup` | **35 passed**, zero skipped/failed. Covers orchestration, failures, ownership, serialization, authenticated IPC, stale/PID-reuse protection, remote Docker refusal and real sanitized log files. Docker-stopped transitions here use a deterministic adapter. |
| `npm.cmd run test:startup:api` | **1 passed**. Actual copied Nest entry point, actual `npm.cmd` runner and real database readiness on an isolated loopback port/project state, including a path with spaces. Authenticated graceful stop closed API and runner. Previously existing Room/Guest/Stay/Payment/Document IDs remained present. No migration/seed/mutation endpoint was used. |
| `npm.cmd run test:startup:web` | **1 passed**. Actual installed Next HTTP child, isolated build/port/state. Authenticated stop ran Next cleanup, CLI exited and HTTP ceased responding. Next's documented-in-source SIGTERM exit 143 is accepted. Owner's web service was not stopped. |
| `npm.cmd run test:startup:bot` | **4 passed**. Actual copied bot entry/client/Windows lease/control code; mocked Telegram transport and worker. Verified connected vs running, duplicate rejection, worker cleanup/restart, worker-only mode, stop during initialization and immediate degraded status/network-safe shutdown. This is not a live Telegram transport claim. |
| `npm.cmd test` | **247 passed across nine suites**, no skipped/failed tests; 51.94 seconds. Includes native PostgreSQL/HTTP/hotel behavior and new worker-health authentication/safe diagnostic tests. |
| `npm.cmd run test:redis` | **1 real Redis integration passed**, 5.69 seconds, isolated queue. Confirms stable four schedulers across worker restart and retry processing; does not manipulate production queue data. |
| `npm.cmd run test:e2e` | **10 passed**, 4.0 minutes. Production acceptance build and existing hotel/Telegram-handler/housekeeping/pricing/tariff browser regressions. Telegram transport in these tests remains mocked. |
| `npm.cmd run lint` | Passed after implementing the changes. |
| `npm.cmd run typecheck` | Passed after the standards-compatible abort-signal type boundary correction. |
| `npm.cmd run db:validate` | Passed; no schema change/migration required. |
| `npm.cmd run build` | Passed after bot shutdown hardening: API, bot, shared package and production Next.js. Earlier full acceptance build also passed. |
| Real live START with Docker/apps already running | Reused healthy PostgreSQL/Redis/API/web; no duplicate poller. Correctly returned a non-success all-service result because legacy bot connectivity is unverified. Browser launch was requested successfully after API/web readiness; no hotel mutation was performed. |
| Real simultaneous START | Second operation rejected; no duplicate services created. |
| Real STATUS batch | Reports healthy Engine/databases/API/web and explicit unverified legacy bot/worker. |
| Real STOP with legacy/untracked apps | Correct refusal, no unrelated process killed, no containers/volumes removed. |

Early tests found and resolved: the numeric SID grant required Windows `icacls`'s `*SID` syntax; the API fixture needed the existing PDF fonts; the Telegram fixture required explicit mock-fetch injection into grammY's Node client; a simulated network outage exposed Telegram stop acknowledgment preventing worker cleanup; initialization needed cancellation; and grammY's legacy AbortSignal type needed a narrow, runtime-tested compatibility boundary. The failed disposable bot process from the outage reproduction was cleaned after checking its exact test path and process creation identity; its fixture/junction was subsequently removed. No owner service was terminated. Tests then passed with graceful cleanup. Failed attempts are not represented as passing executions.

## Remaining live acceptance limitations

The old manual services are still intentionally running pending the owner's one-time handoff. Therefore an actual complete default-port START → STOP → START cycle, an actual Docker Desktop cold-start test and live new-runner Telegram connection have **not** been marked verified. The scripts and individual shutdown channels were implemented and exercised; the remaining integrated live test needs those old terminals stopped first. Adapter tests prove readiness/timeout ordering, but are not substituted for a physical Docker Desktop restart.

No Docker Desktop shutdown was attempted while owner services were untracked. No database was reset, no existing record/volume was deleted, no destructive seed or automatic migration ran, no account/password changed, and no unrelated application was stopped. Desktop Docker remains running. The final process check still found exactly one listener each for API/web and one legacy bot process. A scan of the real startup log found zero known credential matches. Full managed ownership will also replace the old manual all-interface listeners with the new loopback-only services. Optional sign-in startup remains off. Rerun the dedicated API/web/bot startup probes after dependency upgrades; the Next control bridge was verified against the installed Next 16.4.6 HTTP-child entry point.

## Main changed source

`scripts/windows/HotelOS.ps1`, `hotelos.mjs`, `manager.mjs`, `runner.mjs`, `common.mjs`, `runtime-control.mjs`/declaration, `web-control.cjs`, `Processes.ps1`; the six batch entry points; `apps/api/src/main.ts` and the protected internal health action; `apps/bot/src/main.ts`, `client.ts`, `scheduler.ts`, `diagnostics.ts`; local-only npm scripts; log/state ignores and tests. No new npm dependency was introduced. Existing business operations, payment/receipt models and scheduler definitions were reused.
