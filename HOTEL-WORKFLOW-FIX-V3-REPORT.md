# HotelOS — Workflow Fix V3 and operational interface update

Review date: 2026-11-26, Asia/Tashkent. Scope: preserve direct room registration, diagnose room 3, clarify housekeeping blockers and improve operational room/task presentation. This report distinguishes actual owner data from disposable acceptance fixtures.

## Proven room 3 diagnosis

Read-only PostgreSQL inspection found:

| Record | Actual value |
| --- | --- |
| Room | 3, `334f6eca-5190-4c56-b11c-4d869b6b5991` |
| Occupancy / cleanliness | OUT_OF_SERVICE / DIRTY |
| Sellable / category / capacity | true / STANDARD_DOUBLE / 2 |
| Latest stay | `2aeed306-5ed2-4e76-b3f3-0b1156b38c9b`, CHECKED_OUT |
| Actual checkout | 2026-11-26 13:12:22.202 Asia/Tashkent |
| Active stays in room | None |
| FULL task | `147b5b37-eac7-43eb-949e-6c527b4e620b`, PENDING |
| Task association | Same room and latest checked-out stay |
| Assigned employee | `b3ce3a3b-1612-4526-9bcd-5bbe67df4c52` |
| Service date | 2026-11-26 in Tashkent; stored at 2026-11-25T19:00:00Z |
| Started / completed | Both null |

The task was created at checkout. CLEANING_CREATED records source CONFIRMED_CHECKOUT; STAY_CHECKED_OUT references this exact task. CLEANING_ASSIGNED records the assigned employee. There is no mismatched stay or duplicate FULL task in this room's inspected history.

The checkout service requires an ACTIVE stay in an OCCUPIED room, locks Room then Stay, and atomically writes CHECKED_OUT, actualCheckOut, VACANT + DIRTY and one FULL task. The room's subsequent ADMIN ROOM_UPDATED event occurred at **13:12:45.019**, approximately 23 seconds after checkout. The current room has version 3 and the corresponding updated timestamp. The room-edit API is the administrative path that accepts OUT_OF_SERVICE. Checkout itself does not write OUT_OF_SERVICE.

The historical ROOM_UPDATED audit event has null metadata, so its original request fields and reason cannot be recovered from the audit alone. The model has no separate maintenance flag/reason column; the administrative restriction is represented by occupancy OUT_OF_SERVICE. The owner explicitly confirmed **“Keep the maintenance restriction.”** No automatic removal or data reconciliation is justified.

## Exact housekeeper failure

HousekeepingService.validContext previously combined four failures into “Xona bo‘sh emas yoki vazifa oldingi yashashga tegishli”: unconfirmed checkout, non-VACANT occupancy, an older stay reference, or an active stay. Room 3 failed the **occupancy !== VACANT** condition because it is intentionally OUT_OF_SERVICE. Its stay association and checkout timestamp are valid. Assignment, service date and timezone do not explain this failure.

The restriction remains a real blocker. Removing stale-task or occupancy validation would bypass the owner's maintenance restriction and was not done. The previous room-card styling also emphasized category and small badges, leaving a dirty room visually subdued; that presentation is corrected independently of backend state.

## Changes

- Room cards derive a primary visual state from actual room fields: ready green, occupied blue, dirty coral/red, cleaning amber, inspection orange and restricted gray. Restricted state takes precedence while the separate dirty badge remains visible. Room number, category, capacity, guest/departure information and unfinished task/assigned employee remain available to authorized reception staff.
- Status labels and Lucide icons accompany color. Cards remain actual keyboard-accessible buttons. Hover uses a small transform; reduced-motion disables it. Responsive room sizing and the existing premium identity remain intact.
- The room drawer explicitly explains OUT_OF_SERVICE and its blocking effect. Future administrative changes accept an optional reason through the existing room update API; the drawer requests that reason when changing occupancy. ROOM_UPDATED now appends previous/new occupancy and rate plus the supplied restriction-change reason. This uses audit metadata, with no schema migration or new room-state model. Existing audit events remain unchanged.
- Room listing exposes a recorded restriction reason when available and a limited unfinished-task/employee summary. Legacy missing reasons are labeled as missing, never invented. Rate-only updates preserve the latest actual restriction-change reason in the list.
- Housekeeping now checks maintenance, missing actual checkout, current occupancy/active stay and stale stay association separately. Error messages explain the specific restriction and the appropriate receptionist/administrator action. The same authoritative validation generates safe blocker text for unfinished task list/detail responses. No passport or financial fields are added to cleaner responses.
- “Mening vazifalarim” presents cleaner tasks as responsive cards with room/floor, type, service date, assignment, real status, timestamps and an explicit primary action. The completion action is “Tozalash tugallandi.” Blocked tasks display an inline explanation and a disabled action; failures after a concurrent change remain inline beside the task as well as refreshing the shared queries.
- Administrators retain assignment controls, accurate filtered totals and history. A table/card toggle preserves the existing searching/sorting/filtering controls; history uses the table. Existing ten-second polling and immediate invalidation remain shared across rooms and tasks.
- Direct new-guest registration and existing-guest placement remain intact and share the same transactional placement logic introduced in V2. No payment is fabricated.

## Required state transitions and maintenance behavior

For an unrestricted room: ACTIVE/OCCUPIED → confirmed CHECKED_OUT + actual timestamp, VACANT + DIRTY and one PENDING FULL task → assigned cleaner IN_PROGRESS/CLEANING → COMPLETED and VACANT + CLEAN. Dirty rooms reject placement. Duplicate completion returns the recorded completion without vacating a later occupant.

For an intentionally restricted room: OUT_OF_SERVICE blocks placement and cleaning start/completion. A cleaner cannot release that restriction. Existing checkout retries do not erase it. Stale tasks remain blocked; existing guarded cancellation/reopening rules are preserved. No task was force-completed or automatically reassigned to another stay.

## Actual data preservation and backup

**No operational records were modified in V3.** Room 3 remains OUT_OF_SERVICE + DIRTY, its real task remains PENDING with the original ID/assignment, and its stay remains CHECKED_OUT. Its exact blocker is intentional maintenance. Starting/completing that real task remains inappropriate until an authorized administrator decides the maintenance restriction has ended.

A fresh PostgreSQL custom-format archive was created as a precaution at `backups/hotelos-workflow-v3-20261126.dump`, access-restricted to the local OS user and ignored by Git. SHA-256: `8f31f7b27788164563918c1274d15dc7c01bdcaf2814eb47a0d924f1bb6da4c4`. PostgreSQL 17.11 pg_restore listed its 161 archive entries successfully. The complete archive was restored with --exit-on-error into a newly named disposable verification database, which contained all 22 rooms; only that generated verification database was dropped. The operational database was not restored, reset, seeded or replaced.

Guest relationships, payments, stay history, original tasks and immutable audit history were preserved. No migration was needed. All workflow mutations in automated acceptance use newly provisioned disposable PostgreSQL databases.

## Verification

Native/API checks: lint, strict typecheck and Prisma validation pass. The complete automated suite passed **197 tests across 8 suites, zero failed/skipped**. This includes four new PostgreSQL/HTTP regressions for room 3 turnover, intentional maintenance with useful blocker/audit reason, a restriction applied during cleaning, and distinct occupied/stale task blockers. All preserved registration, financial, cancelled-task recovery and bot-handler scenarios remain green. The targeted housekeeping suite passed **51 tests**. The separate real Redis integration gate passed **1 test** against local Docker Redis.

Production builds passed through the E2E wrapper, isolated in `.next-e2e` so the active development cache is not reused. The complete browser regression passed **8 workflows, zero failures** in 3.6 minutes, preserving Phases 2–6, the prior redesign flow and V2 registration while adding V3 turnover. After the cleaner filter-disclosure and pending-first refinements, the final affected-flow rerun passed **3 workflows, zero failures** in 1.6 minutes (Phase 4, V2 and V3). These are reruns of covered flows, not eleven distinct workflows. Final lint and typecheck also passed.

A final standalone V3 acceptance/capture run passed **1 test**, zero failures, in 57.3 seconds total (45.9-second scenario). Its fixture setup is now independent when the cleaner does not yet exist. Capture helpers wait for success toasts to disappear so evidence does not cover room cards. Keyboard focus, reduced-motion hover, actual blue/green/red computed surfaces, maintenance visibility, disabled blocked actions, pending-first order, real start/completion and ten-second polling are asserted.

The first complete browser run passed six and failed two: card-generated labels changed the accessible room-cell name, and the new test read API data before login had completed. Explicit cell names and a login-completion wait corrected these, followed by the eight-flow passing run. The first final subset then exposed an older Phase 4 test trying to fill a collapsed filter; its unfinished fixture left another pending task and caused a dependent ordering assertion to fail. The test now opens the real disclosure before filling the filter. These failures were reproduced and corrected, not skipped.

The UI detector ran once and recorded 41 advisories (23 palette, 16 type-size and 2 radius references), including existing premium stylesheet drift. The room-state colors are intentional, narrowly scoped additions explicitly requested by the owner. Existing global badges, DESIGN.md and design sidecar remain preserved; unrelated advisories were not silently suppressed or repaired. See `.impeccable/review/workflow-v3/detector.json` and the scoped direction in `.impeccable/surfaces/workflow-v3.md`.

## Verified screenshots

All captures below come from the final disposable-data browser run. The gray restricted room and subsequent ready room are test scenarios; the owner's real room 3 remains restricted. These files were opened and visually inspected after capture.

| Evidence | Capture |
| --- | --- |
| Occupied room 3, blue | [Desktop](.impeccable/review/workflow-v3/occupied-desktop.png) |
| Normal checkout, dirty red room 3 | [Desktop](.impeccable/review/workflow-v3/dirty-desktop.png), [mobile](.impeccable/review/workflow-v3/dirty-mobile.png) |
| Restricted and dirty, actual reason displayed | [Desktop](.impeccable/review/workflow-v3/restricted-desktop.png) |
| Cleaner sees maintenance blocker | [Desktop](.impeccable/review/workflow-v3/cleaner-blocked-desktop.png), [mobile](.impeccable/review/workflow-v3/cleaner-blocked-mobile.png) |
| Valid cleaning in progress | [Mobile](.impeccable/review/workflow-v3/cleaner-progress-mobile.png) |
| Completed cleaner task | [Desktop](.impeccable/review/workflow-v3/cleaner-completed-desktop.png) |
| Room 3 ready after real completion/polling | [Desktop](.impeccable/review/workflow-v3/ready-desktop.png) |
| Original completed task retained in history | [Desktop](.impeccable/review/workflow-v3/history-desktop.png) |

Independent UI finish review returned **ship**, with no material UI fixes. All ten final captures were inspected. The verdict is limited to the reviewed interface source/renders and does not certify backend correctness, deployment or live Telegram. The review is recorded in `.impeccable/review/workflow-v3/finish-review.md`.

## Applicable acceptance outcomes

| Outcome | Verified evidence |
| --- | --- |
| A. Direct room registration preserved | Native tests and passing V2 browser flow execute actual combined registration/check-in |
| B. Normal checkout visibly dirty and unavailable | Room-3 native/API and browser assertions: CHECKED_OUT with timestamp, VACANT + DIRTY, exactly one task, red card and placement denial |
| C. Valid assigned cleaner can start and complete | Native/API tests and separate cleaner browser session; maintenance deliberately blocks the real owner task |
| D. Otherwise eligible room becomes ready | Real completion and polling in disposable acceptance show VACANT + CLEAN and green card |
| E. Invalid tasks remain blocked | Separate maintenance, occupied and stale-reference assertions; task/stay history retained |
| F. UI reflects database state | Computed style/state assertions, live polling, ten reviewed captures and read-only confirmation of the owner's unchanged restriction |

## Operational limits and manual follow-up

Room 3 must remain unavailable while maintenance is active, as the owner requested. There is no unresolved proof that its checkout or task association requires repair. The positive start/complete/ready sequence is tested on an otherwise identical unrestricted room-3 disposable fixture; fixture restriction release is never applied to the owner's room.

Telegram bot token, explicit test chat and test employee credentials are absent from the local environment. No live Telegram message was sent, and live employee-device delivery/completion is not claimed. Existing bot handler tests use mocked Telegram transport and real PostgreSQL/HTTP services.

The local API was initially a separate non-watching process with no V3 restrictionReason property in its Swagger document. The owner then confirmed restarting it. A subsequent read-only check verified **V3 restrictionReason schema present**, documentation HTTP **200** and readiness HTTP **200**. A fresh database read confirmed room 3 still OUT_OF_SERVICE + DIRTY and the original task still PENDING. The local API activation step is now verified; no restart remains pending for this update. This does not claim a real guest or cleaner mutation in the owner's database. Full production deployment, HTTPS, remote recovery and previous operational acceptance gates remain outside this local update.

Automatic approval review previously rejected stopping the existing API process with the stated reason “blocked by policy.” No alternative termination method was attempted. The owner performed the restart, after which activation was verified as described above.
