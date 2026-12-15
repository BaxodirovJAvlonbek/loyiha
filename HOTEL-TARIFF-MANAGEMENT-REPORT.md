# HotelOS centralized room tariff management

Reviewed 12 December 2026, Asia/Tashkent. The attached Centralized Room Tariff Management request governs this change. Earlier reports are historical evidence, not proof of this implementation.

## Implementation

ADMIN has a new **Xonalar tariflari** sidebar page, with subtitle **Xonalarning standart bir kechalik narxlarini boshqarish**. It loads actual database tariffs and shows physical/sellable/configured/unconfigured room counts, four tariff groups and theoretical nightly revenue. No example rates are assigned at startup, in migrations or in operational data.

The four group cards show room-number chips, membership counts, configured/missing counts, a common current rate or **Turli narxlar belgilangan**, an editable grouped UZS input and affected-room count. Each has **Guruh tarifini saqlash**; **Barcha tariflarni saqlash** submits only edited groups. Mixed groups start without a replacement value. Untouched groups are excluded.

**Xonalar bo‘yicha narxlar** provides individual edits and a table with room, floor, category, capacity, default rate and occupancy/cleanliness. Search by room number and filters by group, floor and configured/missing tariff are available. Room 9 is excluded.

Both bulk and individual edits require a server-generated before/after preview followed by explicit confirmation. Bulk previews enumerate every target room and warn that existing individual prices will also be replaced. Canceling a preview writes nothing. Drafts are preserved during background refresh. Navigation, logout, reload and individual-editor dismissal warn about unsaved edits. Loading, error, success, disabled and no-results states are implemented.

The theoretical revenue is the BigInt sum of configured default tariffs of sellable rooms. It is labeled **Barcha xonalar band bo‘lgandagi bir kechalik nazariy tushum**, explicitly distinguished from actual/guaranteed income and flagged incomplete while tariffs are missing. Unsaved drafts do not change this figure.

## Exact inventory and grouping

| Group | Rooms | Count |
| --- | --- | --- |
| Standart, 2 kishilik | 1, 2, 3, 4, 5, 6, 7 | 7 |
| Standart, 1 kishilik | 8, 10, 11, 12, 13, 14 | 6 |
| Lyuks, 3 kishilik | 15, 16, 17, 18, 21 | 5 |
| Lyuks, ikki kishilik karavot | 19, 20, 22 | 3 |
| Staff-only, excluded | 9 | 1 |

Read-only operational inspection confirmed these numbers, floors, categories, capacities and DOUBLE layouts for 19/20/22. It found 22 physical rooms, 21 sellable rooms and 41 guest beds. Three sellable rooms had positive defaults and 18 had zero defaults at this inspection; configured tariffs totaled 510,000 UZS. These are observations, not assigned values. No operational tariffs or hotel records were changed by this task.

The server verifies exact membership and inventory metadata before listing or applying tariffs. Unexpected inventory fails with a recoverable conflict; the feature does not repair or reseed rooms. Group definitions are derived views, not another tariff database.

## Data model, authorization and transaction rules

- `Room.nightlyRate` remains the authoritative future default. `Stay.nightlyRate` remains the agreed snapshot. No Prisma schema change or migration is needed; existing room versions, audit rows and integer money fields are reused.
- GET `/room-tariffs`, POST `/room-tariffs/preview` and POST `/room-tariffs/apply` are ADMIN-only. The shared session, Origin and CSRF guards apply. Other roles cannot access or mutate tariffs. RECEPTIONIST retains agreed-price check-in permissions.
- Every new rate must be a positive decimal integer string, at most 1,000,000,000,000,000 UZS. Zero, negatives, decimals, malformed and excessive values are rejected. Existing zero values remain until explicitly configured. The legacy room patch also rejects zero/new staff-room prices.
- Bulk requests must contain the complete verified membership of each selected group and one new rate per group. Duplicate, unknown, incomplete or forged targets are rejected. Individual requests contain exactly one sellable room and no group IDs.
- Apply requires `confirm: true`, locks room rows in stable UUID order and validates expected versions inside the transaction. A changed version rejects the complete request. Prices, version increments and one audit event per changed room commit together. An injected audit failure proves rollback, including earlier room updates in the batch. Unchanged prices produce no tariff audit or version bump.
- Audit events retain administrator identity, timestamp, affected room, before/after rate and `BULK`/`INDIVIDUAL` operation. The ADMIN audit viewer exposes these bounded metadata values. Legacy individual room edits also retain before/after audit metadata and accept expected versions; the current room editor sends its captured version.
- Tariff operations update no Stay, Guest, Payment, Document, CleaningTask, room occupancy, cleanliness, bed layout or maintenance restriction. Native tests compare active/historical records, debt and immutable receipt bytes before and after tariff changes.

## Synchronization and existing workflows

Saving invalidates the existing hotel queries plus the tariff query. Room cards show the saved default, remove the missing-price label when configured, and both check-in paths prefill the latest tariff. Negotiated rates remain editable and cannot modify defaults. Normal tariff saves require no restart.

The shared UZS input was hardened after a browser reproduction: rewriting the value during focus could collapse an existing selection and concatenate replacement digits. It now leaves focus unchanged, switches to raw digits on edit, preserves the caret when removing separators and formats on blur.

The owner confirms negotiated pricing and CHEF/HOUSEKEEPER Telegram profiles work. Read-only inspection now confirms the running API advertises the earlier negotiated-price schema, resolving the previous pricing report's activation uncertainty. This task changes no bot handler, account link, 04:00 scheduler, Redis/BullMQ job or credential.

## Changed source and tests

| File | Purpose |
| --- | --- |
| `apps/api/src/room-tariffs.ts` | Verified inventory/groups, actual summaries, preview, validation, transactional version-checked apply and audit. |
| `apps/api/src/app.ts` | Register tariff controller in production and test applications. |
| `apps/api/src/validation.ts`, `hotel.ts` | Reuse positive-rate validation, protect legacy staff/zero tariff writes, version-check current individual editor. |
| `apps/api/src/audit.ts` | Tariff action and safe before/after/operation metadata. |
| `apps/web/src/components/room-tariffs.tsx` | Group/individual page, drafts, filters, confirmations, refresh and unsaved warnings. |
| `apps/web/src/components/hotel-app.tsx` | ADMIN navigation and cancelable navigation/logout guard. |
| `apps/web/src/components/rooms.tsx`, `finance.tsx`, `check-in-pricing.tsx` | Card prices, captured editor version, query invalidation and reliable UZS replacement/caret behavior. |
| `apps/web/src/lib/types.ts`, `apps/web/src/app/layout.tsx`, `tariffs.css` | Typed room versions, scoped responsive tariff layout using incumbent design tokens. |
| `tests/phase4.test.ts`, `tests/phase6.test.ts` | Seventeen tariff scenarios plus immutable historical receipt/debt regression. |
| `tests/e2e/zzz-tariffs.spec.ts` | Actual individual/mixed/bulk/confirmation/navigation/prefill/role workflow and captures. |
| `tests/e2e-server.ts`, `tests/e2e/zz-pricing.spec.ts`, `tests/e2e/phase6.spec.ts` | Preserve a zero default on disposable room 11 without calling the now-protected zero-price API; the existing document workflow explicitly enters an agreed positive rate. |
| `eslint.config.mjs` | Exclude generated `.test-db` and browser-report artifacts; application/test source stays linted. |

The new page extends the incumbent HotelOS design: shared controls, drawer, table, palette and typography; four cards as specifically requested. DESIGN.md and its sidecar are preserved. The sidebar scrolls when the additional ADMIN item exceeds the viewport.

## Executed checks

| Check | Actual outcome |
| --- | --- |
| `npm.cmd test` | 241 passed in eight suites, zero failures/skips; 54.07 seconds. Native disposable PostgreSQL and actual HTTP endpoints. |
| `npm.cmd run lint` | Passed after generated test-build artifacts were excluded. |
| `npm.cmd run typecheck` | Passed after the input, active-view indicator and mobile-table changes. |
| `npm.cmd run db:validate` | Passed. |
| `npm.cmd run build` | Passed through the browser-test wrapper, covering API, bot, shared and production Next.js. |
| `TEST_REDIS_URL=redis://127.0.0.1:6379 npm.cmd run test:redis` (PowerShell environment assignment) | One real Redis integration test passed; 5.90 seconds. Uses the existing isolated queue fixture. |
| `npm.cmd run test:e2e -- zzz-tariffs.spec.ts` | Dedicated workflow passed; 13.5 seconds for the scenario, 23.3 seconds total. |
| Final `npm.cmd run test:e2e` | Ten workflows passed, zero failures/skips, 4.0 minutes. Tariff scenario: 12.8 seconds, including final view styling and mobile horizontal-scroll/edit checks. |

Early native tests exposed a test-helper GET request containing a body; that helper was fixed, and the complete suite then passed. Browser runs reproduced the UZS selection issue and an overly exact mixed-price text assertion; these were corrected without skipping requirements. The first full browser run completed with nine passes and one document-workflow failure: room 11's newly preserved zero default required an explicit agreed price, which was added to that test. Lint initially traversed a generated prior web build in `.test-db`; generated artifacts were excluded rather than changing generated code or weakening source rules. Failed attempts are not counted as passing runs.

## Screenshots and scoped review

The first desktop/mobile capture batch was opened and checked. It exposed missing visual selection on the view buttons and an unclear mobile table overflow affordance. The buttons now show the incumbent active treatment; the table has a mobile scroll hint and a keyboard-focusable named scroll region. The final full regression passed, including reaching the mobile edit action by scrolling sideways and opening its editor.

All five final captures were opened and validated. Desktop viewport: 1440 × 1100; mobile: 390 × 844. Full-page images start at the document top. The confirmation drawer has its own scroll; background beneath the viewport boundary is the underlying page.

- [Group cards, desktop](.impeccable/review/tariffs/groups-desktop.png): mixed-price groups before bulk changes.
- [Group cards, mobile](.impeccable/review/tariffs/groups-mobile.png): all configured after confirmed test saves.
- [Before/after confirmation](.impeccable/review/tariffs/confirmation-desktop.png): room 5's individual price is visible; unchanged room 11 is marked unchanged; 20 of 21 selected rooms change.
- [Individual room table, desktop](.impeccable/review/tariffs/rooms-desktop.png).
- [Individual room table, mobile](.impeccable/review/tariffs/rooms-mobile.png): leftmost columns and explicit scroll instruction; action columns are reached by the tested horizontal scroll.

Independent scoped UI finish review returned **ship**, with no material UI findings. [Five-section review](.impeccable/review/tariffs/finish-review.md). The first reviewer attempt stopped at a usage limit before delivering its report; a new reviewer completed a fresh full source/capture review. This is UI evidence only, not backend or live-operation certification. These captures contain disposable fixture rates and statuses, not live hotel records.

The tariff-task detector ran once. It reported zero primary findings and seven advisory font-size findings in `tariffs.css`; the complete output is `.impeccable/review/tariffs/detector.json`. These concern 26px summaries/revenue, a 16px revenue heading, 24px current prices, 12px helper text and 22px inputs/mobile prices, outside the extracted DESIGN.md ramp. The independent reviewer acknowledged each advisory and found no material visual defect. No finding was hidden or rerun; DESIGN.md is not rewritten as a side effect.

## Activation and remaining limitations

After the owner started the API, read-only verification confirmed HTTP 200 readiness with the database connected, and Swagger exposed GET `/room-tariffs`, POST `/room-tariffs/preview` and POST `/room-tariffs/apply`, together with the negotiated check-in schema. Unauthenticated tariff access returned HTTP 401. The new API code is active; no live hotel tariff was changed to test it. The web server was not listening on port 3000, so the existing `npm.cmd run dev:web` command was started separately. Its login page then returned HTTP 200 at http://localhost:3000, and the web tariff proxy returned the expected HTTP 401 without a session. For future API code reloads, use its launch terminal (stop an older API there with Ctrl+C first):

```powershell
Set-Location D:\bmi\loyiha
npm.cmd run dev:api
```

Leave the working Telegram bot running. The earlier automatic approval review blocked the agent from stopping the owner's API (“blocked by policy”); no owner process was stopped. The web development server reloads source normally. A web server serving a production build needs its usual rebuild/restart; acceptance builds use the separate `.next-e2e` directory.

Actual tariff values remain for the owner to enter and confirm. No operational save is performed merely to prove the feature. A stale preview requires reloading current tariffs and reviewing again. Group writes intentionally replace selected members' individual defaults only after the enumerated warning/preview; individual overrides are ordinary Room values, not a separate permanent exemption flag. Automated Telegram and housekeeping regressions passed. Browser acceptance used Chromium/Edge; this task does not claim a new live Telegram delivery or a full production/security certification.
