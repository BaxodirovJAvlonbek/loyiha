# Guest workflow fixes and premium redesign

Reviewed 2026-11-12. Changes are in the existing HotelOS repository. Test data is disposable; no operational database, audit history or Docker volume was reset.

## Diagnosis and reproduction

**A — Room association was difficult to find.** Guest creation intentionally creates a reusable Guest profile, not a Stay. The list API returned no current-stay relationship, the guest table had no active-room link, and successful creation closed the drawer without a direct check-in continuation. Room cards omitted guest names and expected departure even though the relationship existed. This was a visibility/navigation gap, not evidence of a broken Room → Stay → StayGuest foreign key. A browser regression was first run against the prior build and failed at the missing save-and-check-in action.

**B — Ambiguous cancellation and editing dead ends.** Source audit found one exact “Bekor qilish” button in room editing: it only called setMode('detail'). It did not send a cancellation request. There is no API endpoint or allowed PATCH field that cancels an occupied stay. Actual cancellation buttons apply to cleaning tasks, Telegram links/codes and report decisions, with different guarded services. Reproduction verifies room-edit dismissal and leaving checkout do not change ACTIVE/OCCUPIED or create an actual checkout. A POST to an invented stay-cancel endpoint returns 404; attempting status=CANCELLED through stay editing returns 400.

The owner's precise earlier click/record cannot be identified from source alone, and no production audit record was supplied. This report does not claim to have restored that record or that an occupied stay was actually cancelled. Guest editing previously required returning to Mijozlar; occupied room details offered no direct guest edit. These navigation and terminology problems are corrected. A cancelled full-cleaning task is a separate recoverable situation handled through the existing guarded reopen service.

## Implemented changes

- Guest list API includes current active-stay room references. Room-grid API includes role-protected primary guest names and planned departure; it does not add passport fields to the grid response.
- Guest profile saving remains independent of occupancy. “Saqlash va xonaga joylashtirish” saves the profile, then offers only currently ready, sellable rooms, prominently displays the selected room and preselects that guest in the existing check-in form. Additional selected guests go through the same transactional check-in service. A failed check-in leaves the saved profile accessible; it does not fabricate occupancy.
- Active-room links appear beside guest identity, including the first visible column on phones. Guest history retains room/stay relationships and offers navigation to the active room. Room cards show guest name, capacity, occupancy, cleanliness, planned departure and required full cleaning using text as well as color.
- Occupied room details allow guest editing, account/payment access, checkout confirmation, stay navigation, report navigation and cleaning history. Permitted guest edits retain StayGuest/payment/audit links; issued document snapshots remain immutable.
- Room-edit dismissal now says “O‘zgarishlarni saqlamasdan qaytish”, explains its scope, and confirms discarding changed room values. Guest edits warn before closing a dirty form and retain input when dismissal is declined. Inline validation/server errors remain visible.
- Checkout still uses the existing explicit financial acknowledgment and actual-departure confirmation. The existing transaction sets CHECKED_OUT, actualCheckOut, VACANT + DIRTY and one FULL_CLEANING task. Repeated confirmation cannot produce another task. Planned/overdue departures remain occupied.
- Room cleaning history exposes task status, assigned employee and timestamps, plus navigation to management. ADMIN can reopen a cancelled FULL_CLEANING task through the existing service after confirmation; its room/stay/conflict checks and audit write remain in force. No generic stay restoration or direct “make room ready” bypass was introduced. Unknown orphan/inconsistent states display a stop-and-investigate explanation instead of an invented correction.
- Check-in rejects staff room 9, occupied/out-of-service rooms and unfinished cleaning with specific Uzbek messages.

## Database and security

No migration or new status was necessary. Stay remains ACTIVE/CHECKED_OUT/CANCELLED. Existing locking order, capacity checks, unique constraints and transactions remain authoritative. Profile duplicates remain prevented by the existing passport uniqueness constraint. Runtime sessions, Origin/CSRF, role restrictions, payment records, immutable PDFs and Telegram access boundaries remain in place.

## Changed files

| Files | Change |
| --- | --- |
| apps/api/src/hotel.ts | Active room references in guest lists, safe guest names in room grid, actionable check-in denials |
| apps/web/src/components/guest-register.tsx | Profile/check-in continuation, visible room link, inline errors and dirty-edit protection |
| apps/web/src/components/rooms.tsx | Preselected guest check-in, guest editing, explicit dismissal, room/stay/cleaning access |
| apps/web/src/components/housekeeping.tsx | ADMIN cancelled-full-task recovery link through existing service, Uzbek departure wording |
| apps/web/src/components/hotel-app.tsx | Navigation from a guest to its actual room |
| apps/web/src/components/stays.tsx | Historical editing restrictions explained |
| apps/web/src/components/dashboard.tsx | Icons for existing real metrics |
| apps/web/src/app/premium.css and layout.tsx | Shared redesigned system and responsive/reduced-motion treatment |
| apps/web/public/assets/hotel/ | Two generated originals, three optimized WebP variants and provenance |
| tests/bugfix.test.ts and tests/e2e/redesign.spec.ts | Six new database regressions, end-to-end workflow and screen captures |
| PRODUCT.md, README.md, docs/IMPLEMENTATION-REVIEW.md, this report | Current product direction, behavior and verification evidence |
| DESIGN.md and .impeccable/design.json | Extracted shipping colors, type, component states, spacing and responsive rules for future changes |

## Redesigned screens and artwork

Login, dashboard, room grid/detail, registration, guest list/history/edit, active stays, checkout, payments, housekeeping, documents, hotel settings and audit share the new premium system. The recognizable side navigation and default guest register remain. Deep blue/slate navigation, warm neutral ground, white work areas, restrained brass accents, system sans typography, rounded surfaces and subtle offset shadows replace the earlier flat treatment.

Two original artwork assets were actually generated with the built-in image tool:

| Asset | Shipping files | Use |
| --- | --- | --- |
| Contemporary boutique lobby, no people/text/logos | public/assets/hotel/lobby-1920.webp and lobby-960.webp | Behind the opaque readable login form, as the owner selected |
| Low-contrast blue/slate architectural forms | public/assets/hotel/dashboard-architecture.webp | Dashboard heading only, away from operational tables |

Files live under apps/web/. The larger lobby asset is about 106 KB, mobile 48 KB and dashboard 6 KB. Exact prompts and generation provenance are retained in JSON sidecars and EXIF metadata. Asset scan found three shipping rasters and zero missing provenance records. Responsive background selection, solid-color fallbacks and reduced-motion overrides are included. No stock image was downloaded and no production hotel identity or data was invented.

## Verification

- Baseline rerun: 176 tests passed, zero skipped.
- Current full native/unit/API suite: 182 tests passed across eight suites, zero skipped. Six new scenarios verify profile-only behavior, primary/additional guest linkage across API views, unsupported stay cancellation, clear staff/occupied denial, guest editing/duplicate protection, and overdue/checkout/payment/task invariants.
- Lint, strict typecheck, schema validation and production builds executed successfully. Dependency audit reported zero vulnerabilities.
- All six browser workflows passed in a combined run, preserving Phases 2–6 and adding registration-to-room linking, dismissed room/checkout forms, dirty guest-edit protection, actual checkout and task handoff. An earlier run encountered a single ECONNRESET in the unchanged private-worker-route denial check; the full rerun returned the expected 404 and passed. No security assertion was removed.
- The final combined browser run also verifies the active-room link in the phone viewport, guest history, and ADMIN reopening of a deliberately cancelled FULL_CLEANING task without changing the checked-out stay, room occupancy or task identity. This operates only on disposable fixtures.
- Desktop (1440px) and phone (390px) screenshots cover all named sections plus registration validation, selected room, room detail, checkout and handoff. Tests assert the document does not overflow the viewport; wide tables retain horizontal scrolling. Loading-state captures were corrected to wait for all application loaders before review.
- Independent frontend finish review: **ship**, all 29 required screenshots reviewed, no material fixes identified in that frontend scope. The review inspected source and screenshots; it does not independently certify backend behavior, live services or deployment. The final combined Playwright run passed six workflows in 2.5 minutes. Design documentation is persisted in DESIGN.md and .impeccable/design.json; JSON parsing and asset provenance checks pass.

Executed quality commands: `npm run lint`, `npm run typecheck`, `npm test`, `npm run db:validate`, `npm run build`, `npm run test:e2e`; final expanded browser assertions were then verified by `npx playwright test`. `npm audit --audit-level=moderate` reported zero vulnerabilities. Real Redis checks were not executed because a local Redis server remains unavailable.

## Remaining limits and owner decisions

The original affected production record remains unexamined; identifying it requires the exact guest/stay or audit reference. Do not restore it speculatively. Arbitrary orphan-state repair and reversing a genuine historical checkout are not provided. A cancelled cleaning task may be reopened only if existing service checks accept its original context.

Unsaved guest edits are protected when closing their drawer; a browser reload or leaving the entire application can still discard a draft. Other workstations refresh through existing polling. Historical stay dates are read-only; the current guest profile remains editable by authorized staff.

Live Redis, Telegram delivery, Docker, HTTPS, encrypted off-host restoration and physical printer checks retain the outstanding deployment gates in PRODUCTION-READINESS.md. No production deployment or external messaging was performed. The generated artwork is decorative rather than a claim about the hotel's actual premises. No new owner approval is required for the implemented local changes; deployment credentials, real printer acceptance, official templates and retention decisions remain owner/operator steps.
