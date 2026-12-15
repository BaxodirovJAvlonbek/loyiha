# HotelOS

Isolated Windows 7 / Chrome 109 demonstration: [demo startup instructions](docs/DEMO-STARTUP.md) and [Cloudflare integration report](CLOUDFLARE-INTEGRATION-REPORT.md). Use `START-HOTELOS-DEMO.bat` / `STOP-HOTELOS-DEMO.bat`; production startup shortcuts are separate.

Hotel management for a 22-room hotel in Uzbekistan. Uzbek Latin interface, Asia/Tashkent hotel dates, integer UZS accounting.

## Windows one-click startup

Normal START uses the production Next.js build on loopback without HMR. Authorized employee devices can open https://javlonbee.tail410de4.ts.net through private Tailscale Serve; local reception uses http://localhost:3000. See [Tailscale integration and actual verification](TAILSCALE-INTEGRATION-REPORT.md). Development remains separate with `npm.cmd run dev:web`.

Use the desktop shortcuts **HotelOS — Ishga tushirish** and **HotelOS — To‘xtatish**, or the project-root START/STOP/STATUS batch files. One time only, old manually launched API/web/bot terminals must be stopped with Ctrl+C before the new launcher can own their graceful shutdown; it will reuse them safely and refuse duplicate polling meanwhile. Docker Desktop stays open, data/volumes are preserved, and sign-in autostart is opt-in and currently disabled. [Usage and troubleshooting](docs/WINDOWS-STARTUP.md) · [Actual tests and remaining live acceptance](STARTUP-AUTOMATION-REPORT.md).

## Implementation status

Phases 1–6 application features, Critical Workflow Fixes V2/V3 and Telegram Integration V2 have local implementation and test evidence. The owner reports CHEF and HOUSEKEEPER Telegram profiles working; automated transport tests remain mocked and do not certify a new live delivery. The guest register remains the default receptionist entry screen. See [the pricing fix report](HOTEL-PRICING-FIX-REPORT.md), [Telegram integration report](HOTEL-TELEGRAM-INTEGRATION-V2-REPORT.md) and [implementation review](docs/IMPLEMENTATION-REVIEW.md) for evidence and remaining requirements.

The 12 December tariff update adds the ADMIN **Xonalar tariflari** page: four verified groups, confirmed bulk/individual edits, stale-preview protection and theoretical revenue. **241 automated tests, ten browser workflows and one real Redis test passed**; lint, typecheck, Prisma validation and production build passed. After the owner started the API, readiness and all three new tariff routes were verified; see [the tariff management report](HOTEL-TARIFF-MANAGEMENT-REPORT.md). Normal tariff saves require no restart.

The owner confirms negotiated check-in pricing works, and the running API advertises its agreed-rate schema. Room defaults remain separate from saved stay rates. No actual hotel tariffs are filled with example values. See [the pricing report](HOTEL-PRICING-FIX-REPORT.md) for the earlier implementation evidence.

| Phase | Status |
| --- | --- |
| 1. Repository, database schema/migration and exact room seed | Verified locally, including native PostgreSQL migration/seed execution; Docker deployment remains unverified |
| 2. Authentication, permissions, users, rooms, guests and active stays | Implemented and tested; see verification below |
| 3. Dashboard, payments, confirmed checkout | Implemented and verified on native PostgreSQL and in production-browser flows |
| 4. Housekeeping and two-stage checkout reporting | Implemented; native PostgreSQL/API tests and production-browser turnover flow verified |
| 5. Linked Telegram accounts, BullMQ jobs and daily reports | Implemented; real Redis integration gate passed; local bot/browser tests mock Telegram transport; live Telegram remains open |
| 6. PDFs, full audit/settings UI, workflow/security/deployment review | Application features and disposable recovery verified locally; live infrastructure acceptance remains open |

Production acceptance remains open pending the deployment gates below. No default accounts or passwords are seeded.

## Repository

```text
apps/web        Next.js App Router, React, Tailwind, strict TypeScript
apps/api        NestJS REST, sessions, permissions, hotel APIs and Swagger
apps/bot        grammY private-chat bot, BullMQ schedules and outbox worker
packages/shared Hotel date, role and integer-money primitives
prisma          Schema, committed SQL migration, validated room seed
tests           Native PostgreSQL, HTTP integration, constraints and Playwright tests
deploy          Caddy HTTPS reverse proxy
```

Frontend dependencies include TanStack Query/Table, React Hook Form, Zod and Lucide. The UI includes local shadcn-style Radix dialog/button components and Sonner toasts. Prisma 7.10.1 is pinned with its matching client and PostgreSQL driver adapter; connection configuration lives in prisma.config.ts. Runtime versions are locked in package-lock.json.

## Local development (PowerShell)

Install Node.js 22.12+ and Docker Desktop with Linux containers. Start Docker Desktop before running Compose.

```powershell
Copy-Item .env.example .env
# Edit .env: replace the placeholder database password in both entries.
npm ci
npm run db:generate
docker compose up -d postgres redis
npm run db:deploy
npm run db:seed
$env:BOOTSTRAP_ADMIN_USERNAME = 'admin'
$env:BOOTSTRAP_ADMIN_PASSWORD = Read-Host 'Yangi administrator paroli (kamida 12 belgi)' -MaskInput
try { npm run admin:bootstrap } finally { Remove-Item Env:\BOOTSTRAP_ADMIN_PASSWORD }
npm run dev:api
```

In a second terminal, run `npm run dev:web`. Open http://localhost:3000. API readiness is http://localhost:3001/health/ready; Swagger is http://localhost:3001/docs. API/bot development scripts load the root `.env`. The web app uses a same-origin `/api` proxy targeting localhost:3001 by default; set INTERNAL_API_URL in its process environment if the API is elsewhere. Set WEB_ORIGIN to the exact browser origin (including port). Login and all mutations require that origin. To start Telegram scaffolding, set TELEGRAM_BOT_TOKEN and run `npm run dev:bot`.

The seed creates room numbers 1–22, with room 9 non-sellable. It never overwrites operational rates, occupancy, cleanliness or settings. It refuses unexpected rooms and altered confirmed floor/category/capacity/sellability/DOUBLE assignments, rolling back instead of silently repairing them. Unspecified bed layouts can be configured without being reset. Room 9 has zero **guest** capacity because staff bed count is unspecified. Only rooms 19, 20 and 22 have a specified DOUBLE bed layout; other bed types remain unknown.

## Checks

```powershell
npm run lint
npm run typecheck
npm test
npm run db:validate
npm run build
```

Tests run against native disposable PostgreSQL by default, including real Prisma migration deployment, seed/bootstrap commands, HTTP authentication/permissions, and concurrent check-in. The test dependency supplies PostgreSQL binaries on supported Windows/macOS/Linux platforms; it does not install a system service. Additional PGlite tests verify the SQL migration. No database integration suite is intentionally skipped.

Optionally set TEST_DATABASE_URL to an isolated PostgreSQL server whose test user can create/drop databases. Each suite creates a uniquely named database, applies migrations and drops only that database afterward. Do not point tests at production. Native test clusters live under ignored `.test-db/` and are stopped/removed after use.

Browser tests require a built application and a Chromium-family browser:

```powershell
npm run test:e2e
```

Windows defaults to installed Microsoft Edge. On Linux run `npx playwright install --with-deps chromium`; set PLAYWRIGHT_CHANNEL when another supported installed browser is needed. Tests provision a disposable database and temporary random administrator credentials, start the real API/Next server, exercise the user interface, then shut them down. Browser fixtures and generated credentials are never production seed data.

Current verification (2026-12-11): lint, strict typecheck, Prisma validation, production builds, **211 automated tests (zero skipped)**, **eight Playwright workflows**, and **one real Redis integration test** pass. Browser coverage includes direct new-guest registration in room 4, actual checkout, assigned-housekeeper completion, automatic ready-room polling and completed history. The test command builds to `.next-e2e`, separate from the active development cache. Docker PostgreSQL/Redis are available; the actual local database backup was restored successfully into a disposable database before guarded corrections to rooms 2 and 8. Application image builds, full deployment/HTTPS, live Telegram and GitHub Actions remain unverified. See [the V3 workflow report](HOTEL-WORKFLOW-FIX-V3-REPORT.md) for current evidence; older reports retain their phase-specific results.

## Guest registration and room workflow

V3 adds status-driven room surfaces and cleaner task cards with table mode, inline blockers and pending-first ordering. OUT_OF_SERVICE remains a blocking administrative restriction, independent of cleanliness. Actual room 3 was checked out correctly and remains OUT_OF_SERVICE + DIRTY at the owner’s explicit request; its pending task is correctly blocked until maintenance ends. Future room updates append before/after occupancy and any supplied reason to audit metadata. No operational data was repaired or changed in V3.

Clicking a ready room opens inline new-guest registration by default, with an existing-guest option. The combined registration endpoint creates/reuses the guest and checks in through the same locked placement logic in one transaction. Failed placement rolls back newly created guest data. Request retries are actor/payload-bound; no payment is created. Checkout uses 12:00 Asia/Tashkent. The normal hotel policy now disables post-cleaning inspection: authorized FULL completion makes the vacant room CLEAN atomically. Housekeeping provides today/all/pending/in-progress/completed/history views, all-date history by default and a filter reset; other stations poll every ten seconds.

“Mehmonni saqlash” creates a reusable profile and does not occupy a room. “Saqlash va xonaga joylashtirish” continues to the existing check-in form: select a ready room, verify its prominent number, add registered companions within capacity, then confirm departure date and placement. A saved profile remains available if room assignment fails. Only the existing transactional check-in service changes occupancy.

Active room links sit under guest names in Mijozlar and open the matching room/stay. Occupied room details provide guest editing, payments, checkout, cleaning history and navigation to stay/report management. Guest history preserves the actual room relationship. Room-edit “O‘zgarishlarni saqlamasdan qaytish” only closes editing; it does not cancel the stay. Actual departure requires “Ketishni tasdiqlash” and the existing confirmation/account safeguards. ADMIN may reopen an incorrectly cancelled full-cleaning task from room history through existing guarded services; arbitrary stay restoration is not offered.

The interface uses blue/slate navigation, warm neutral work surfaces and restrained gold details. Original generated lobby artwork sits behind the login form; a subtle architectural asset appears only in the dashboard heading. Optimized responsive WebP assets and provenance live in apps/web/public/assets/hotel. Tables remain scrollable on narrow screens; statuses retain readable text.

## Dashboard, payments and checkout

- **Boshqaruv paneli** reads all 11 KPIs, today's departures, continuing stays and alerts from PostgreSQL. Total rooms includes the staff room; occupied/vacant/ready/dirty metrics describe sellable rooms. Current guests counts individual registered guests in ACTIVE stays. Stayovers continue beyond the current hotel date. Overdue includes all ACTIVE stays at or past their planned checkout instant, including earlier dates.
- **To‘lovlar** records CASH/Naqd and CARD/Plastik payments. Full, partial and multiple payments are supported, including settlement after checkout. Only COMPLETED records contribute to balances. UNPAID/PARTIAL/PAID are derived from the current stay total. A zero-priced stay is PAID with no balance due. Monetary fields are decimal strings in APIs and BIGINT/integer arithmetic internally.
- Filter history by room, guest name, hotel-local date, method, stay payment status and transaction-record status. Exact guestId filtering is available through the API. A history list cannot show a stay with no transactions: those unpaid accounts appear in dashboard alerts and the payment account picker.
- Each payment attempt uses a UUID idempotencyKey. Identical retries return the original transaction; changed payloads with the same key fail. The form retains unresolved network attempts in the authenticated browser session across drawer closes and reuses the key. Logout clears that cache. Overpayment is rejected; there are no payment-edit/delete/refund/void actions that could silently rewrite history.
- **Ketishni tasdiqlash** opens the current account. Staff must confirm actual departure and separately acknowledge any unpaid balance. The server compares displayed total/paid amounts with locked current values; changed accounts require a fresh confirmation. Debt remains visible after departure and is never silently marked paid.
- Checkout locks Room then Stay and atomically records CHECKED_OUT + actual timestamp, VACANT + DIRTY, one FULL_CLEANING task and an audit event. Open LIGHT_CLEANING tasks through the checkout date are cancelled. Related pending checkout reports, if present, are confirmed in that transaction; the housekeeper reporting/review interface is now implemented in Phase 4.
- Repeating checkout does not dirty or vacate the room again, even after it has another guest. VACANT + DIRTY, OUT_OF_SERVICE and STAFF_ONLY rooms reject new check-in. Assigned-housekeeper completion now makes rooms ready through Phase 4 state validation; there is no mark-clean shortcut.
- Local mutations immediately invalidate the dashboard, room, stay, guest and financial queries. Other stations poll operational data every **10 seconds** and refresh on window focus; this is polling, not a deployed push/WebSocket guarantee.

New protected API routes:

| Method | Route | Behavior |
| --- | --- | --- |
| GET | /dashboard/summary | Consistent-snapshot KPIs and query timestamp |
| GET | /dashboard/departures | Paginated today's active departures, search by room/name |
| GET | /dashboard/stayovers | Paginated continuing active stays |
| GET | /dashboard/alerts | Paginated OVERDUE/UNPAID/DIRTY/UNAVAILABLE alerts |
| GET / POST | /payments | Filtered transaction history / idempotent payment recording |
| GET | /stays/:id/payments | Current account totals and paginated payment history |
| POST | /stays/:id/check-out | Explicit, idempotent actual checkout |

All routes require ADMIN or RECEPTIONIST. POST /payments accepts stayId, amount (decimal string), method and idempotencyKey (UUID). POST check-out requires confirm=true, expectedTotalAmount and expectedPaidAmount (decimal strings); acknowledgeUnpaid=true is also required when a balance remains. Swagger documents request bodies, filters and authorization in development. Financial totals, rows and counts use repeatable-read snapshots for each response; mutations serialize through row/advisory locks.

## Database design and invariants

All required entities are modeled, plus hashed authentication sessions and a daily job-run ledger. Timestamps use `timestamptz` (instants); service dates use PostgreSQL `date` (hotel calendar days). Occupancy, cleanliness, room category and bed type are separate fields. Payments and stay prices use PostgreSQL BIGINT in whole UZS; APIs serialize money as decimal strings. Payment balance status is calculated from completed payments rather than stored redundantly. Existing overpaid imported accounts expose creditAmount instead of negative debt; recording further overpayment is prohibited.

The migration adds partial unique indexes for one ACTIVE stay per room, one primary guest per stay, one PENDING departure report per stay, and at most one FULL_CLEANING task per stay. Composite foreign keys prevent a task/report referencing a different room than its stay. Checks reject invalid capacity, negative money and inconsistent checkout/review timestamps. A deferred constraint trigger checks capacity, staff-room exclusion, at least one guest and exactly one primary guest at transaction commit for ACTIVE stays, permitting stay + guests to be inserted atomically. History uses restrictive foreign keys.

`prisma/constraints.sql` is the readable source of custom constraints appended to the initial generated migration. For future changes, create a new versioned migration; do not edit an already deployed migration. An automated check verifies the initial migration contains this constraint source.

The implemented check-in service locks the room row (`SELECT ... FOR UPDATE`) in a transaction, checks VACANT + CLEAN + sellable, locks selected guests, adds all guests, then sets OCCUPIED. The partial unique index independently prevents concurrent active stays. Database constraints supplement backend authorization; they do not replace it.

Planned checkout is only a timestamp. No trigger or job checks out a stay at 12:00. Pending departure reports do not change rooms/stays. AWAITING_CHECKOUT is a housekeeping-report classification, not a cleaning type. The schema deduplicates LIGHT_CLEANING by stay/type/date and FULL_CLEANING by stay across dates. The shared checkout service creates the full task and cancels open light tasks through the checkout date. Daily generation, task execution and report review are implemented in Phase 4.

## Housekeeping and departure reports (Phase 4)

Tozalash provides hotel-date selection, category/status counts, five tabs, room/floor/type/status/employee filters, sorting, pagination and history. ADMIN/RECEPTIONIST assign and reassign unfinished tasks, cancel/reopen with audit, and inspect completed full cleaning. ADMIN alone creates manual tasks and configures inspection. HOUSEKEEPER sees only assigned tasks, starts before completing, and can submit departure reports and view their own report status. CHEF has no housekeeping access. Housekeeper API payloads omit guest identities/passports and financial fields.

Generate today's plan manually with “Bugungi rejani yaratish” or call HousekeepingService.generateDaily from a trusted job. Continuing active stays receive one LIGHT task per stay/day; due or overdue departures appear as AWAITING_CHECKOUT, keep OCCUPIED and receive no ordinary LIGHT or automatic FULL. Unfinished FULL tasks carry forward. Regenerate after changing departure dates to reconcile unfinished LIGHT tasks. Generation for past/future dates is rejected; manual future tasks are permitted but cannot be executed early. Selected-date reads show stored tasks in their **current state**, not a reconstruction of historical room occupancy.

A housekeeper departure report leaves the stay/room/tasks unchanged. The dashboard inbox lets reception reject (“Hali band”) or confirm with the existing account form, fresh financial totals and unpaid acknowledgment. Confirmation uses the same CheckoutService transaction as direct checkout: CHECKED_OUT, VACANT + DIRTY, one FULL task, report resolution and audit. FULL completion by the assigned worker sets CLEAN, or INSPECTION when enabled; only an authorized inspection then makes it ready. LIGHT completion preserves occupancy. Retrying an old completion/checkout never changes a newer stay.

| Method | Route | Permission / purpose |
| --- | --- | --- |
| GET | /cleaning-tasks, /cleaning-tasks/history, /cleaning-tasks/:id | Managers all; housekeepers assigned tasks only |
| POST | /cleaning-tasks/generate-daily | ADMIN/RECEPTIONIST; current hotel date |
| POST | /cleaning-tasks | ADMIN; validated manual task |
| PATCH | /cleaning-tasks/:id/assign | ADMIN/RECEPTIONIST; active housekeeper or null |
| POST | /cleaning-tasks/:id/start, /complete | Assigned active HOUSEKEEPER |
| POST | /cleaning-tasks/:id/cancel, /reopen, /inspect | ADMIN/RECEPTIONIST; state validation |
| GET | /housekeeping/daily-plan, /housekeeping/policy | Operational role-scoped data |
| GET | /housekeeping/assignees | ADMIN/RECEPTIONIST; eligible employees |
| PATCH | /housekeeping/policy | ADMIN; inspectionEnabled boolean |
| GET | /checkout-reports, /checkout-reports/:id | Managers all; housekeepers own reports |
| GET / POST | /checkout-reports/eligible-rooms / /checkout-reports | HOUSEKEEPER; safe occupied-room candidates / report creation |
| POST | /checkout-reports/:id/confirm, /reject | ADMIN/RECEPTIONIST; financial confirmation / confirm=true rejection |

All mutations retain session, CSRF and trusted-origin checks. No task deletion endpoint exists. The new versioned migration adds completion/inspection actors, task notes and cancellation context, plus one IN_PROGRESS task per room. Historical migrations are preserved. The Phase 5 worker now schedules generation and notification delivery; live-service verification is described below.

## Container deployment foundation

```powershell
docker compose --profile app up -d --build
docker compose --profile app run --rm migrate npm run db:seed
```

Compose waits for PostgreSQL/Redis health, applies migrations as a one-shot service, then starts API/web. The shared image builds all apps and runs as a non-root user. Docker build and container startup require validation on a Docker-enabled host. App/data ports bind to loopback only. For remote deployments set WEB_ORIGIN to the public HTTPS origin, SITE_ADDRESS to the DNS hostname, and start:

```powershell
docker compose --profile app --profile https up -d --build
```

Caddy routes `/api/*` to Nest and everything else to Next. Public DNS and inbound 80/443 must reach the host for automatic certificates. Keep database/Redis off the public network. Use a random URL-safe database password, or percent-encode reserved characters in the database URL. Environment files are ignored by git and excluded from image builds.

Authentication now uses Argon2id, hashed opaque sessions, HttpOnly/SameSite cookies, Secure cookies in production, trusted-Origin and CSRF checks, role guards and throttling. Swagger is disabled in production. Account deactivation/password/role edits revoke existing sessions. Receptionist and admin roles alone can access guest/passport APIs; chef and housekeeper accounts cannot use the hotel-record APIs.

The current rate limiter is in process memory. Compose runs one API instance; restarts reset limits. Before scaling API replicas, add shared throttling storage. TRUST_PROXY is configured by Compose for Caddy's private network; leave it unset locally. Verify client IP handling in the final deployment. Compose now provisions a separate non-DDL runtime role after migrations; configure RUNTIME_DB_USER, RUNTIME_DB_PASSWORD and RUNTIME_DATABASE_URL. Before production, complete the [deployment gates](docs/PRODUCTION-READINESS.md), approve retention periods and verify encrypted off-host recovery.

To bootstrap the first administrator inside Compose, set BOOTSTRAP_ADMIN_PASSWORD in your terminal environment, then run `docker compose --profile app run --rm -e BOOTSTRAP_ADMIN_PASSWORD -e BOOTSTRAP_ADMIN_USERNAME api npm run admin:bootstrap`. Clear the password environment variable afterward. The command refuses to create a second administrator once one exists. Create subsequent staff accounts from Xodimlar.

## Backups

The backup service uses real pg_dump custom archives, optional age encryption (mandatory in production), a consistent-snapshot manifest, protected local retention and encrypted-copy support. PDFs, frozen print copies and logos reside in PostgreSQL and are included. Configure a real off-host mount; two folders on one disk do not provide off-host recovery.

Run `docker compose --profile ops run --rm --build backup` after configuring BACKUP_ENCRYPTION_RECIPIENT and storage. Daily systemd units are supplied in deploy/. Follow the [operations runbook](docs/OPERATIONS.md) for scheduling, decryption and `npm run db:restore-check -- <decrypted.dump> <manifest.json>`. The checker creates/drops only its new random disposable database and verifies table counts, document bytes and stay integrity. It never restores over production.

`npm run test:backup` requires matching pg_dump/pg_restore on PATH or PG_BIN. A real native PostgreSQL dump/restore plus least-privilege runtime test passed locally with official PostgreSQL 18.6 Windows clients. Production encryption, remote-copy recovery and timer execution remain deployment checks. Never commit dumps, private identities or `.env`. See [retention policy](docs/DATA-RETENTION.md).

## Telegram, breakfast and background workers (Phase 5)

The grammY bot now links active HOUSEKEEPER/CHEF accounts by immutable numeric Telegram ID. ADMIN manages linking in Xodimlar: generate a 10-minute, cryptographically random single-use code, copy its one-time display, revoke a link, disable/enable Telegram access and regenerate codes. Only a SHA-256 digest is stored; replacement/revocation preserves code and audit history while invalidating unused codes. Five attempts per Telegram ID per ten-minute window are tracked in PostgreSQL. Role/activation changes revoke links; every bot action and delivery rechecks current access. `/logout` unlinks only Telegram and leaves web credentials unchanged.

Private-chat commands: `/start`, `/help`, `/today`, `/logout`; CHEF also has `/breakfast`. Housekeepers see assigned tasks and task-specific start/complete buttons, refresh, and safe occupied-room departure reporting. The bot calls existing HousekeepingService and CheckoutReportsService through an authenticated private internal API. It never sets room state independently or confirms checkout. Callback IDs and assignments are revalidated in the backend. Chef responses contain only registered-person totals and calculation times; room lists, guest identities and financial fields are excluded. Housekeepers have daily overview, full/light/completed categories and safe task-specific actions.

Breakfast counts individual StayGuest registrations using actual check-in/checkout instants, including additional guests, planned departures and overdue unconfirmed departures. Staff room 9, cancelled stays, actual departures and future check-ins are excluded. Current calculation is separate from the immutable official daily snapshot. Snapshot creation is serialized and idempotent per hotel date. The snapshot retains the actual calculation timestamp and the intended 04:00 time; delayed recovery is explicitly marked rather than pretending to reconstruct missed occupancy.

Both roles share one immutable daily guest-count snapshot. Housekeeper occupied-room/planned-departure details are stored alongside the count; task availability is live and assignment-scoped. Refreshes reconcile current classification without rewriting the snapshot. HOUSEKEEPING_AUTO_ASSIGN_SINGLE=true explicitly assigns new tasks only when exactly one active housekeeper exists; it defaults to false.

BullMQ registers stable schedules for 04:00 breakfast and 04:00 housekeeping, both explicitly in Asia/Tashkent. A durable PostgreSQL job ledger deduplicates replicas/retries. Processing has concurrency one per worker, exponential queue retry and five attempts per date. Persistent Redis uses the existing AOF volume. At startup and every minute a recovery job reconciles **today only**, after each due time. It never recreates previous dates. Recovery-created snapshots are explicitly delayed, even after a short outage; stale queued daily messages are suppressed. The stable housekeeping scheduler ID replaces its old 08:00 pattern, verified against real Redis. Housekeeping reuses the Phase 4 generator and does not assign arbitrary staff. Unassigned tasks create internal manager alerts and remain visible in the dashboard/Tozalash.

Checkout writes its logical manager/full-cleaning event into the same database transaction. Assignment creates a recipient-specific message when appropriate. Redis/Telegram calls occur only after commit, when the worker polls the durable outbox. Delivery claims use a two-minute lease and fencing token, revalidate current role/link generation/assignment, retry temporary failures with backoff and Telegram retry-after, and retain sent/failed history. A worker death after its fifth claim eventually marks delivery uncertain/failed rather than leaving it indefinitely sending. A revoked/relinked account cannot receive messages queued for an older link.

Telegram sendMessage and PostgreSQL acknowledgments are not atomic. If Telegram accepts a message but the acknowledgment is lost, lease recovery can send a duplicate. This is best-effort duplicate suppression, **not exactly-once delivery**. A regression test exercises that ambiguity. The dashboard displays pending/failed Telegram deliveries, live unassigned tasks, last breakfast and successful-delivery timestamps, schedules and expandable notification/job history; the original eleven KPI definitions are unchanged.

### Configuration and processes

Set TELEGRAM_BOT_TOKEN from BotFather, REDIS_URL, WORKER_API_URL (private Nest API address) and INTERNAL_WORKER_SECRET (at least 32 random characters; use 32 random bytes encoded as 64 hex characters). The same internal secret must be configured in API and worker environments. It is a server credential, never a browser role header. Internal routes are omitted from Swagger and blocked by both Next's browser proxy and Caddy's public API route. Preserve private API/Redis networking and protect environment files.

`npm run dev:bot` starts the bot/worker from the root environment file. BOT_MODE=all runs one polling bot plus workers; BOT_MODE=polling runs only polling; BOT_MODE=worker runs only background workers and may have multiple replicas. Run only one polling/all process for a token. Startup validates the token with Telegram getMe; shutdown closes polling, queue and workers. Without a token, the entry point reports that the bot is disabled and does not schedule or deliver messages.

On a Docker-enabled host, after configuring `.env`:

```powershell
docker compose --profile app --profile telegram up -d --build
```

The bot waits for API readiness and Redis health; the API waits for migration deployment. No direct database credentials are required by the bot process. This Compose startup has not been executed locally.

### Additional API

| Method | Route | Permission / behavior |
| --- | --- | --- |
| POST | /telegram/link-code | ADMIN, userId; returns new code once |
| GET | /telegram/link-status?userId=… | ADMIN, status/expiry only; no code/hash/token |
| POST | /telegram/revoke | ADMIN, userId, confirm=true, optional enabled |
| GET | /breakfast/current | ADMIN/RECEPTIONIST/CHEF; safe current aggregates |
| GET | /breakfast/daily?serviceDate=… | ADMIN/RECEPTIONIST/CHEF; stored snapshot or null |
| POST | /breakfast/generate-daily | ADMIN/RECEPTIONIST; today's snapshot after 04:00 |
| GET | /notifications | ADMIN/RECEPTIONIST; paginated channel/status/history |
| GET | /notifications/status | ADMIN/RECEPTIONIST; delivery/job/scheduling indicators |

Web mutations preserve session, Origin and CSRF checks. Worker-only `/internal/telegram`, `/internal/automation` and `/internal/outbox/*` require the separate server credential; they do not accept an actor ID/role from a browser. Queue payloads contain only job names; notification payloads contain task IDs/dates rather than guest profiles or preformatted sensitive records.

### Verification and live smoke procedure

Normal `npm test` uses native PostgreSQL with real migrations and real grammY handlers; only the external Telegram transport and queue registration boundary are mocked. The Phase 5 browser flow combines web code generation with real bot handlers and backend services. No production Telegram messages are required or sent by tests.

An additional **real Redis** gate is available separately:

```powershell
$env:TEST_REDIS_URL = 'redis://localhost:6379'
npm run test:redis
```

It creates a random isolated test queue, verifies persisted timezone schedules through worker restart and temporary processor retry, then removes only that queue. This gate is wired to the Redis CI service but has not been executed on this Windows machine, where Redis/WSL/Docker are unavailable. CI configuration is not evidence of a successful CI run.

For a live smoke test on the deployment host:

1. Deploy migrations, API, Redis and one polling bot/worker with protected real credentials. Check startup/health without logging tokens.
2. In Xodimlar, generate a code for an active housekeeper and chef. In each account's private bot chat, send `/start`, then the code. Confirm role-specific menus; invalid/expired/reused codes must fail.
3. Assign a real task in Tozalash; use `/today`, start, then complete. Verify the room transitions through the existing cleaning rules. Report a departure and confirm that the room stays occupied until the receptionist reviews it with the financial form.
4. Confirm checkout, verify one FULL task and an internal unassigned alert, assign it and verify the new task notification. Check the retained delivery status in the dashboard.
5. Compare chef `/breakfast` with the registered people in active rooms. Verify that later registration changes affect current results while the stored daily snapshot remains unchanged.
6. Observe the both 04:00 jobs in Asia/Tashkent and their ledger/outbox records. Restart workers and verify no duplicate logical snapshot/task/event. Validate Redis persistence with the separate gate above.
7. Revoke a link or disable the employee in Xodimlar, then verify the old Telegram ID is denied. Test `/logout` with another linked account and confirm its web login still works.

Live Telegram delivery, real Redis execution, Docker/HTTPS and infrastructure recovery must be verified before operational deployment.

## Documents, settings and audit (Phase 6)

Hujjatlar issues and preserves server-side PDFs using actual hotel records. A departure confirmation requires confirmed actual checkout; a payment acknowledgment selects one completed transaction. A separately titled payment summary includes cumulative totals and distinct payment references. No generated document claims certified fiscal or immigration status.

ADMIN first saves the actual hotel name, address and phone in Sozlamalar; optional company/contact details, PNG/JPEG logo, footer, bilingual labels and 58–100 mm receipt width follow. Operational times remain fixed/read-only. ADMIN/RECEPTIONIST can search history, preview, download and open the browser print dialog; stay and guest history contain issuance actions. Physical printer/driver acceptance remains a hotel-host check.

Issued PDFs, branding, values and printable HTML are immutable database snapshots with checksums and transactional unique numbers. Retry uses the same payload-bound request key; an explicit correction creates a replacement with a reason while retaining the original. Historical legacy records lacking bytes are labeled accordingly. ADMIN Amallar tarixi offers safe, read-only filtering, sorting and pagination without exposing arbitrary sensitive metadata.

| Method | Route | Permission / behavior |
| --- | --- | --- |
| GET / POST | /documents | Manager history filters / idempotent issuance |
| GET | /documents/:id | Manager metadata, snapshot and replacement history |
| GET | /documents/:id/pdf | Manager stored PDF; download=true sets attachment |
| GET | /documents/:id/print | Manager immutable printable copy |
| GET / PATCH | /settings/hotel | Manager read / ADMIN profile update |
| POST | /settings/hotel/logo | ADMIN bounded validated/re-encoded PNG/JPEG or removal |
| GET | /audit and /audit/facets | ADMIN safe history and filter options |

Swagger 0.6.0 describes these contracts in development; production Swagger remains disabled. New migration: `20261111140000_documents_settings_audit`. See [implementation review](docs/IMPLEMENTATION-REVIEW.md) and [production readiness report](docs/PRODUCTION-READINESS.md) for evidence, changed files, limitations and the remaining live gates. Production acceptance remains open.
