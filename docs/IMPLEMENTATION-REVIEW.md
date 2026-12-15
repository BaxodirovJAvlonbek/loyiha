# HotelOS Master Prompt v1.1 implementation review

Latest follow-up: 2026-12-12 centralized room tariffs. [Implementation, current verification and activation](../HOTEL-TARIFF-MANAGEMENT-REPORT.md). ADMIN-only group/individual pricing reuses Room.nightlyRate, with exact inventory validation, before/after confirmation, transactional audit and stale-version rejection. **241 automated tests, ten browser workflows and one real Redis test passed**; lint, typecheck, Prisma validation and production builds passed. After the owner started the API, readiness returned HTTP 200 and all three tariff routes were present; unauthenticated tariff access returned HTTP 401. No operational tariffs, room inventory or historical stays/payments/receipts were changed.

Previous pricing baseline: 2026-12-12 room pricing/payment fix. [Diagnosis, implementation and verification](../HOTEL-PRICING-FIX-REPORT.md). **223 automated tests, nine browser workflows and one real Redis integration test passed**; lint, typecheck, Prisma validation and production build passed. The owner subsequently confirmed negotiated pricing works, and the live API now advertises that schema. Both check-in entry points accept a positive agreed rate, save it on Stay and preserve Room defaults. Explicit payment uses the existing ledger in the same drawer after check-in. No migration or operational data changes were needed.

The previous Telegram Integration V2 baseline was 211 tests and eight browser workflows. Both role reports are scheduled at 04:00 Asia/Tashkent and share the daily guest-count snapshot. Chef outputs omit room details; housekeeper menus use existing task/report services. The owner now reports both Telegram profiles working; this pricing task does not claim a new live delivery test. [Telegram implementation and startup evidence](../HOTEL-TELEGRAM-INTEGRATION-V2-REPORT.md). Previous phase results below are historical evidence.

Reviewed 2026-11-11. Scope: audit Phase 1, implement Phase 2, then the supplied Phase 3–6 prompts. Source was inspected directly: schema, custom constraints, migrations, seed, authentication, room/stay locks, checkout/payment services, frontend and tests. The guest register remains the default receptionist screen, as requested. Attached prompts supply implementation requirements; this review records observed code and executions rather than treating earlier documentation as proof.

## Phase 1 findings and fixes

| Finding | Resolution and evidence |
| --- | --- |
| Seed checked totals but could accept incorrect floor/category/capacity assignments | Validates each confirmed room and rolls back on mismatch. Native PostgreSQL test alters room 1 while retaining totals and verifies refusal. |
| Shared money parser accepted values above PostgreSQL BIGINT | Signed-64-bit bound and overflow regression assertion. API uses bounded decimal strings for rates/computed totals. |
| CI Compose validation referenced a missing environment file | CI copies the placeholder template before configuration validation. Actual Docker/Compose startup remains unverified locally. |
| API lacked managed database shutdown | Nest lifecycle disconnects database; HTTP fixtures close app and database. |
| Original database tests lacked native external execution | Portable native PostgreSQL fixtures run real Prisma migration deploy, seed and administrator bootstrap. PGlite remains additional SQL-engine coverage. |
| Authentication/business APIs were absent | Implemented in Phase 2; schema existence alone was not counted as functionality. |

Historical migrations are retained. Phase 2 needed no schema migration because the original entities already supported its workflows. Phase 3 added payment-filter indexes through a new versioned migration.

## Phase 2 implementation and verification

| Area | Implemented behavior and verification |
| --- | --- |
| Authentication | Argon2id passwords; random opaque sessions stored as hashes; eight-hour expiry; HttpOnly/SameSite cookies and production Secure flag; logout. HTTP tests cover wrong/correct passwords, expiry, revocation, cookie attributes and storage. |
| Permissions | Default-deny role guard; only ADMIN/RECEPTIONIST access guests, rooms and stays; only ADMIN manages staff and room rates. All four roles are exercised; receptionist browser has no staff administration. |
| Request security | Trusted Origin, session-bound CSRF, throttling, bounded validation, generic database failures, no-store responses and development-only Swagger. HTTP security and contract tests plus production builds. |
| Accounts | One-time bootstrap command; staff creation/edit/activation/deactivation; role/password changes revoke sessions; last active administrator protection; paginated/filtered/sorted staff list. Real CLI and HTTP/browser verification. |
| Guest register | Individual guests, passport uniqueness, name/passport and field/date filters, sorting, pagination, editing and stay history. API/browser tests. Guest register is the default manager entry screen. |
| Rooms | Confirmed 22-room inventory, room 9 non-sellable, capacity 41; floor/category/occupancy/cleanliness separately displayed; admin price/service-status updates. Inventory/API/browser tests and responsive captures. |
| Stays | Transactional immediate check-in, individual primary/additional guests, capacity and sellable/VACANT/CLEAN checks, integer pricing, planned departure at 12:00 hotel time and active-stay edits. No scheduled automatic checkout. |
| Concurrency | Room lock before availability check, ordered guest locks before registration check and independent partial uniqueness. Native parallel HTTP tests prevent duplicate room bookings and one guest simultaneously occupying two rooms. |
| Audit/privacy | Transactional login/logout/account/guest/room/check-in/stay-edit events. Metadata excludes password/passport values. Restricted roles cannot retrieve guest/passport APIs. |
| Interface | Uzbek Latin, real queries/mutations, invalidation, loading/error/empty states, responsive shell, linked validation and accessible focus-restoring drawers. Production-browser flow and independent finish review; its two accessibility fixes were resolved. |

## Phase 3 implementation and evidence

| Requirement | Implemented behavior and verification |
| --- | --- |
| Dashboard | Eleven database-derived KPIs, individual StayGuest counting, today's departures, continuing stays and OVERDUE/UNPAID/DIRTY/UNAVAILABLE alerts, search and pagination. Native fixture checks exact inventory, guest counts, balances and dates. |
| Money/history | BigInt arithmetic and decimal-string APIs, separate transactions, multiple/partial/full payment, completed-only balances and historical settlement. Filters by room/individual guest/date/method/status. Precision beyond Number.MAX_SAFE_INTEGER is tested. No ordinary payment update/delete endpoint. |
| Payment concurrency | Payload-bound UUID idempotency, advisory key lock, Stay balance lock. Concurrent same-key submissions produce one payment/audit; different keys cannot exceed remaining balance. Browser deliberately drops a committed response, closes/reopens and retries, retaining one transaction. |
| Confirmed checkout | Explicit ADMIN/RECEPTIONIST confirmation, fresh expected totals, unpaid acknowledgment, Room → Stay locks, actual timestamp, CHECKED_OUT, VACANT + DIRTY, one FULL task, related pending-report resolution and audit in one transaction. |
| Checkout concurrency | Parallel requests produce one transition/FULL/audit/timestamp. Old checkout replay after a newer stay cannot touch current room state. |
| Failure atomicity | Injected checkout audit failure rolls back stay, room and cleaning task. |
| Preserved rules | Planned noon never releases a room; overdue stays remain OCCUPIED; dirty/staff/out-of-service rooms reject check-in; post-checkout debt remains visible and can be settled later. |
| UI/refresh | Dashboard/payment pages, shared financial form and explicit checkout acknowledgment, immediate query invalidation and ten-second operational polling. Navigation resets document scroll. |
| API/migration | Guarded/validated documented routes with query/body contracts; repeatable-read financial snapshots; new 20261111110000_payment_filters indexes. All migrations deploy in native tests. |

The historical Phase 1–3 baseline was 76 passing tests and two production-browser flows. That baseline was rerun successfully before Phase 4 edits. The Phase 3 independent frontend review returned no required fixes from its source/capture review; this did not certify deployment or backend security comprehensively.

## Phase 4 implementation and evidence

The existing CheckoutService was extended through one shared transactional finish method. Report confirmation does not implement a second checkout algorithm. Existing tables/enums are reused. No Telegram linking/delivery, breakfast calculation or scheduler was added.

| Requirement | Implementation and verification |
| --- | --- |
| Daily cleaning plan | Reusable generateDaily service; hotel-local service dates; one LIGHT per continuing stay/day; due/overdue AWAITING_CHECKOUT without release or automatic FULL; staff exclusion; unfinished FULL carryover. Tests cover concurrent/repeated generation and Tashkent midnight at UTC 19:00. |
| Task execution | Eligible active housekeeper assignment, own-task scope, PENDING → IN_PROGRESS → COMPLETED, start/completion times and actor. FULL validates associated latest checked-out stay and VACANT room; LIGHT preserves OCCUPIED. Duplicate/stale retries cannot alter a newer stay. |
| History/policy | Reassignment preserves startedAt and prior audits; cancel/reopen are explicit and audited; completed rows cannot be cancelled or deleted. Optional inspection requires manager approval before CLEAN readiness. Room drawers display recent task history; Tozalash provides paginated full history. |
| Reports | Correct occupied stay, authenticated active HOUSEKEEPER, one pending report. Creation leaves stay/room/tasks unchanged. Rejection preserves active occupied stay. Manager confirmation requires existing financial checks and unpaid acknowledgment. |
| Concurrency | Native PostgreSQL races: duplicate reports, confirm/confirm, direct/report checkout, reject/confirm, generation and completion. Exactly one transition/FULL/audit; safe idempotent replays may return success without another transition. |
| Atomicity | Injected audit failures prove completion/room rollback and report confirmation/stay/room/FULL rollback. |
| Security/API | Fresh active-role checks inside services; existing role guards, CSRF and trusted Origin; bounded inputs, filters, sorting, pagination and Swagger metadata. HOUSEKEEPER cannot confirm checkout, access finances or process payments; CHEF cannot manage housekeeping; inactive accounts cannot act. Privacy tests assert no passport, credentials or financial fields in housekeeper payloads. |
| Interface | Five Tozalash tabs, status/category counts, date selection, filters/search/sort/pagination, assignment/reassignment, ADMIN manual tasks, execution, confirmation, audit details and inspection policy. Dashboard pending-report count/review reuses financial components. Restricted housekeeper workbench exposes no guest/payment navigation. Mobile worker rows stack with labelled controls. |
| Database | New 20261111120000_housekeeping migration adds completion/inspection actors with restrictive FKs, notes/cancellation context, one-IN_PROGRESS-per-room partial index and inspection consistency check. Original migrations and composite room/stay constraints remain intact. |
| Browser acceptance | ADMIN assigns real LIGHT task; assigned HOUSEKEEPER starts/completes; RECEPTIONIST opens housekeeping, rejects a report then confirms a new one with unpaid acknowledgment; room becomes VACANT + DIRTY; assigned FULL completion makes CLEAN; next check-in succeeds and previous checkout/cleaning history remains. Phase 2/3 browser regressions also pass. |

The independent frontend finish review found a keyboard-only tab/filter inconsistency: End/Arrow navigation could retain PENDING in the history tab. Pointer and keyboard activation now share the same reset helper. The production-browser regression selects PENDING, presses End to Tarix, verifies the cleared filter and completed history, then presses Home and verifies focus. The reviewer reopened all five final captures, scored this fix resolved and returned ship within the reviewed frontend scope; this is not backend or deployment certification.

The 36 Phase 4 API scenarios combine the prompt's related numbered requirements. Together with the production-browser turnover flow they cover the 40 requested acceptance areas. Captures cover 1440px desktop, 768px tablet, 390px manager/housekeeper mobile and report review. The surface extends the incumbent blue/slate operational design.

An initial full test run passed all 110 assertions but failed Windows native PostgreSQL directory cleanup with EBUSY. The harness now stops PostgreSQL, verifies its disposable directory remains within .test-db and removes it with bounded retries. Two further atomicity/OpenAPI tests were added, and the complete 112-test run passed all five suites. Non-fatal PostgreSQL driver deprecation warnings occur during existing parallel test activity.

## Phase 5 implementation and verification

The Phase 4 baseline was rerun before edits: lint, strict typecheck and all 112 tests passed. Existing housekeeping, reports, checkout/payment and session services were inspected and reused. Implementation adds a private server-to-server worker interface rather than trusting browser role headers or creating separate bot room-state algorithms.

| Area | Implementation and evidence |
| --- | --- |
| Linking | ADMIN-only code generation/status/revoke/enable controls. Active HOUSEKEEPER/CHEF eligibility, random 160-bit codes, SHA-256 digest only, ten-minute expiry, single use, durable invalidation/history and five-attempt per-ID window in PostgreSQL. Native tests cover eligibility, expiration/reuse/replacement, concurrent consumption and duplicate numeric-ID bindings. |
| Revocation/privacy | Every bot command queries current numeric-ID binding, role, enabled and active status. Role/activation edits revoke binding/version and unused codes. `/logout` unlinks Telegram without changing web credentials. Queued messages retain a link version and are suppressed after revoke/relink. No Telegram username authentication or access cache. |
| Bot | Real grammY initialization/getMe, private-chat middleware, safe errors, role menus, `/start`, `/help`, `/today`, `/breakfast`, `/logout`, task pagination/inline start/complete, eligible occupied-room departure reports and refresh. Callback IDs/assignment/stay state are revalidated by existing Phase 4 services. Native tests drive actual grammY update handlers with only outgoing Telegram transport mocked. |
| Breakfast | Reusable calculation at an instant, current calculation, selected daily snapshot and idempotent creation. Actual timestamps determine inclusion; individual StayGuest counts include additional/planned-departure/overdue guests. Staff room/category, cancelled stays, actual checkouts and future arrivals are excluded. Historical staff-room and interval fixtures, person-versus-stay totals and immutable snapshot/current-result divergence are tested. |
| Scheduling | Real BullMQ queue/worker with stable upsertJobScheduler registration, explicit Asia/Tashkent cron patterns, concurrency one per worker, exponential retry and durable five-attempt/date ledger. Fixed clocks verify 04:00 and 08:00 UTC boundaries. Mock queue tests verify stable registration; PostgreSQL tests verify concurrent/restarted logical job deduplication and safe retry/recovery. |
| Missed jobs | Startup and one-minute BullMQ recovery reconcile only today's due jobs. Late breakfast stores the actual calculation time, scheduledFor=04:00 and delayed flag. No previous-day reconstruction or inferred departures. HOUSEKEEPING calls the existing generator; retries retain one LIGHT task and never manufacture FULL for awaiting departure. |
| Outbox | Checkout commits manager/full-cleaning logical events atomically with state/audit. Assignment queues the current eligible recipient; unassigned tasks remain manager alerts. Daily chef/housekeeper messages have unique event/recipient keys. Only IDs/dates are stored in payloads; current authorization and assignment are checked before formatting/delivery. |
| Delivery | One record per claim, two-minute lease, fencing tokens, five attempts, exponential backoff/retry-after, permanent failure handling and retained sent/failed history. Tests exercise claim races, stale acknowledgments, revoked/relinked/reassigned staff, 429/403/network failures, bounded retries and an accepted send followed by lost acknowledgment. The last case deliberately demonstrates possible duplicate Telegram delivery. |
| Web/API | Xodimlar Telegram status and one-time code drawer, copy, expiration feedback, revoke and disable/enable; dashboard operational counters, fixed schedule information and expandable notification/job history. Eleven original KPI definitions remain intact. Browser mutations retain session/CSRF/Origin checks. Internal routes require the separately configured server credential, are absent from Swagger and blocked by public Next/Caddy proxies. |
| Database/deployment | New 20261111130000_telegram_automation migration: link revocation, Telegram access/version, shared attempt windows, snapshot scheduled/delayed metadata and outbox channel/date/lease/version/resolution fields/indexes. Historical migrations are unchanged. Bot uses private HTTP instead of database credentials; Compose waits for healthy migrated API/Redis. BOT_MODE separates one long-polling process from scalable worker replicas. |

Phase 5 source additions: `apps/api/src/telegram.ts`, `breakfast.ts`, `automation.ts`, `notifications.ts`, `outbox.ts`, `phase5-api.ts`; `apps/bot/src/client.ts`, `bot.ts`, `scheduler.ts` with a real main entry point; web Telegram-management and automation-status components/CSS. Existing application registration, guards, account revocation, checkout, assignment and refresh paths were extended. Tests add native HTTP/service/grammY coverage, a cross-channel browser fixture/flow, and a separate Redis integration gate. README, environment template, Compose and CI include configuration and smoke instructions.

The independent frontend finish review identified a notification-history page-size mismatch: ten rows were fetched but the pager defaulted to twenty. The pager now explicitly uses ten. The full browser suite verifies an eleven-record dataset can open page two, read its final row and return to page one. After recapture, the reviewer scored the single fix resolved and returned ship within the reviewed frontend scope; this is not backend or deployment certification.

### Phase 5 verification limits

Telegram transport is mocked in normal automated tests; the bot middleware, HTTP authentication, PostgreSQL and business services execute normally. The Phase 5 browser flow generates codes in Xodimlar, links through actual grammY handlers, executes assigned cleaning, reports departure, confirms it through the web financial form, checks FULL task creation, retrieves chef counts and revokes access. It also verifies expiration feedback, used-code hiding and public-proxy denial of internal actions.

Redis is not installed on this Windows machine, and Docker/WSL are unavailable. A real BullMQ/ioredis connection-refusal test exposed an initialization cleanup wait; startup now has a bounded timeout and closes the queue correctly. The final full test run verifies that path terminates cleanly. This tests an unavailable endpoint, not a running Redis server. The implemented queue's registration boundary is tested with mocks locally. `npm run test:redis` is an explicit additional gate requiring TEST_REDIS_URL: it uses a uniquely named real queue, checks persisted timezone schedules through restart and temporary processor retry, and cleans up only that queue. A Redis CI service and invocation are supplied. Neither the gate nor the GitHub Actions run has been executed locally; their presence is not a verified Redis run.

Live Telegram getMe/polling/delivery, real Redis persistence/restart behavior and Docker/HTTPS deployment still require the README smoke procedure with protected credentials. No production Telegram messages were sent. Revocation suppresses subsequent commands/deliveries; Telegram messages already in flight cannot be recalled. Exactly-once Telegram delivery is neither implemented nor claimed: after remote acceptance but lost local acknowledgment, lease recovery may send again. Exhausted logical daily jobs remain FAILED for manager visibility rather than retrying indefinitely.

## Master Prompt automated-test coverage

| Required tests | Current status |
| --- | --- |
| 1–7: inventory, staff exclusion, capacity, duplicate check-in, occupancy, no automatic checkout | Implemented; inventory, SQL constraints and native HTTP tests |
| 8–12: housekeeper reports and manager confirmation/rejection | Implemented; Phase 4 API/concurrency/atomicity/browser evidence |
| 13–15: direct checkout, one FULL task, idempotency | Implemented; native API and browser evidence |
| 16–19: daily LIGHT, waiting classification, priority and completion | Implemented; Phase 4 API and turnover browser evidence |
| 20–22: breakfast counting and staff exclusion in breakfast reports | Implemented and tested on native PostgreSQL, including additional guests and historical staff-room exclusion |
| 23: chef cannot read passports | HTTP denial test passes |
| 24: housekeeper cannot process payments | Actual payment/financial endpoints reject housekeeper; HTTP tests pass |
| 25: timezone-aware scheduler | BullMQ worker implemented; fixed-clock boundaries, mock registration and native ledger/recovery tests pass. Real Redis execution remains an explicit deployment gate |
| 26: PDF generation | Implemented; real server PDFs, frozen branding/bytes, actual-checkout rules, transaction-specific receipts, native PostgreSQL and browser verification |
| 27: historical stays retained | Restrictive FK, API and browser history checks |
| 28: concurrent receptionists cannot double-book | Native parallel HTTP test passes |

## Verification boundaries

Latest completed runs: **176 Vitest tests passed, zero skipped; five production-browser Playwright flows passed; one separate real backup/restore/runtime-permission integration test passed**. Phase 6 adds 25 native PostgreSQL/API scenarios to the preserved 151-test baseline. The 39 Phase 5 scenarios execute real PostgreSQL/HTTP/business services and grammY handlers with mocked external transports. Final lint, strict TypeScript typecheck, Prisma schema validation and production application builds pass. Native tests run real Prisma migrate deploy in uniquely named disposable UTF-8 databases, including the new document/settings/audit migration. No existing operational database is modified by these tests. The default native binaries come from development-only embedded-postgres; CI can use TEST_DATABASE_URL. PGlite supplements native PostgreSQL and is not the concurrency evidence.

Commands are documented in README. Browser tests include actual authentication, role-specific navigation, guest registration/edit/history, room allocation, stay editing, staff management, keyboard/error behavior, payments, explicit unpaid checkout, housekeeping/report turnover and preserved history. Test fixtures are disposable and are never imported by production seed or application entry points.

Docker image build, Compose startup, Caddy certificates/HTTPS, real Redis, live Telegram, encrypted off-host recovery and the GitHub Actions run were not verified on this computer. A real unencrypted disposable-fixture backup restoration was executed successfully with matching PostgreSQL 18.6 clients; it does not establish production key/storage readiness. Source/configuration presence does not prove executions. `npm audit --audit-level=moderate` reports zero vulnerabilities; this is not a complete security audit.

## Remaining implementation and limits

- Phase 5 deployment verification: run the real-Redis gate and live Telegram smoke procedure, then validate worker persistence and scheduled delivery on the deployment host.
- Phase 6 application scope is implemented and locally verified; complete the live acceptance gates in [production readiness](PRODUCTION-READINESS.md), owner-approved retention periods and real printer/template acceptance.

## Phase 6 review and fixes

The old Document model held metadata without real PDFs. Added immutable stored PDF/print snapshots, transactional numbering, actor/payload-bound issuance retry, explicit replacements and audited access. Departure uses actual checkout only; receipt and summary accounting are distinct. Added ADMIN profile/logo and safe audit interfaces, Unicode rendering, CSP and separate non-DDL runtime credentials. The new versioned migration preserves historical migration files and labels preexisting metadata-only documents LEGACY.

Reproduced Unicode failure in the Windows database fixture: default WIN1252 could not preserve Uzbek names; disposable databases now explicitly use UTF-8. Concurrent issuance, render failure rollback, PDF immutability, unsafe logo rejection, restricted-role access and audit redaction are tested. A case-insensitive historical guest search regression was added. Independent frontend review identified a profile remount on logo-only changes; the form now retains unsaved hotel-profile edits, with browser coverage for upload/removal.

Backup scripts use real pg_dump/pg_restore and exported snapshots, check twelve table counts and stored PDF checksums, reject corrupted archives, and restore only to newly allocated disposable databases. Separate runtime-role verification demonstrates document issuance while denying DDL/audit deletion/content updates. See [operations](OPERATIONS.md) and [retention](DATA-RETENTION.md) for procedures and unverified host obligations.

Daily housekeeping generation is manual/programmatic and scheduled by the configured Phase 5 worker. Automatic generation for past/future dates is rejected; manual future tasks are allowed but cannot start early. Selected-date reads show stored tasks in their current status, not reconstructed historical occupancy; awaiting-checkout classification uses current active stays. Regenerate after departure-date edits to reconcile open LIGHT tasks. Room drawers show the latest ten cleaning records; full paginated history is available in Tozalash.

Other workstations refresh through ten-second polling rather than push. Unresolved browser payment keys persist only within the current authenticated session; reload/restart clears client memory, so staff should check the ledger before entering a new payment after restarting the browser. Refund/void/correction workflows remain unimplemented. The application is not yet a complete operational HotelOS deployment.
