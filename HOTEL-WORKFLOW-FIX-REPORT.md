# HotelOS — Critical Workflow Fixes V2

Verified on 2026-11-25 (Asia/Tashkent). The three workflows are implemented and verified on disposable PostgreSQL/API/browser instances. The existing local API process has not loaded the new routes: a restart remains required. Live Telegram delivery is not verified. This report does not certify full operational deployment.

## Direct registration from a room

Root cause: the room drawer rendered only the existing-profile check-in form. Registering a new profile required leaving the room workflow.

A ready room now opens the new-guest form by default, with “Yangi mehmonni ro‘yxatga olish” and “Mavjud mehmonni tanlash” options. It uses the existing guest validation, readonly room and arrival preview, departure date with 12:00 Asia/Tashkent checkout, current nightly UZS rate, a price preview, registered companions within capacity and optional notes. The server records the actual arrival instant and recalculates the stay price.

`POST /stays/register-and-check-in` validates the entire operation. Both registration paths converge on the same authoritative placement method. Room and guest row locks enforce eligibility, capacity, staff-room exclusion and active-stay conflicts. New guest creation, StayGuest links, active stay, occupancy and audit events commit together; failed placement rolls everything back. No payment transaction is created.

Normalized passport locking and case-insensitive matching safely reuse an identical profile. Conflicting identity details or ambiguous legacy duplicate profiles return a conflict instead of silently merging. UUID request keys are bound to actor and payload in existing audit metadata; identical concurrent retries return the original stay. Uncertain browser requests retain their original payload/key while the drawer remains mounted.

## Cleaning policy and actual rooms 2 and 8

Proven root cause: the actual database had `inspectionEnabled=true`. The existing completion service already handled the disabled policy correctly; enabling inspection sent completed FULL tasks to INSPECTION. The hotel policy has now been changed to false through the existing audited service.

Normal transitions remain authoritative and transactional:

1. Confirmed checkout: CHECKED_OUT, VACANT + DIRTY, exactly one FULL_CLEANING task.
2. Assigned cleaner starts: IN_PROGRESS; room remains unavailable.
3. Authorized completion: COMPLETED and VACANT + CLEAN, immediately eligible for another check-in.

Existing stale-task, occupied-room, assignment, permission and duplicate-completion safeguards are preserved. Explicit inspection remains available only when separately enabled by an administrator.

Before correction, read-only inspection proved both rooms were vacant, their latest associated stays were checked out, and their FULL tasks were completed with matching completion audit evidence:

| Room | Completed task | Service date in Tashkent | Before | After |
| --- | --- | --- | --- | --- |
| 2 | `66ca48bd-1472-4f8d-b520-e84f6494b1d8` | 2026-11-23 | VACANT + INSPECTION | VACANT + CLEAN |
| 8 | `006fb22f-78ab-4102-a226-6aba7febe718` | 2026-11-11 | VACANT + INSPECTION | VACANT + CLEAN |

New ADMIN-only `POST /housekeeping/rooms/:id/reconcile` requires explicit confirmation, locks the relevant records and verifies completed FULL evidence, chronology, the latest checked-out stay, vacant occupancy and absence of unfinished tasks. Missing evidence or conflicts block correction with an error. It records a reconciliation reason in audit history and inspection metadata on the original task; original completion events and stays remain intact. It is idempotent and does not vacate occupied rooms. A guarded action is also available in room cleaning history.

The scoped maintenance script `scripts/reconcile-workflow-v2.ts` executed the same guarded service for rooms 2 and 8 only, under the existing active ADMIN identity. It also disabled inspection through the audited policy service. No bulk SQL, reset or seed was used.

## Missing task diagnosis and synchronization

Read-only diagnosis found three stored, completed FULL tasks. Their service dates were November 11 and November 23, while the screen selected November 25. Today/date filtering and history defaulting to the selected date hid the records. They were not missing from the database, and no replacement tasks were fabricated.

The panel now provides today, all, pending, in-progress, completed and history views plus existing cleaning/report views. History defaults to all dates. “Filtrlarni tozalash” clears filters and opens all tasks. Date controls explain Tashkent boundaries and stored task status; changing a selected date restores a date-scoped view. Empty-state guidance distinguishes selected filters from all-date history.

Cross-date counters now aggregate over the same filtered database query as the task list, independently of pagination. Assigned employee, room, type, service date, real status and start/completion times remain in the task records/table. Current room cleanliness does not overwrite historical task status. Role filters remain enforced server-side.

Web mutations invalidate shared hotel queries. Other workstations poll operational data every ten seconds and on focus. Actual browser acceptance left the administrator on Rooms while a separate cleaner session completed the task; room 4 became Bo‘sh + Toza without a manual page refresh. History displayed that completed task.

Telegram handlers continue to use the same authorized housekeeping service/task IDs as the web. Automated Phase 5 integration and browser tests exercise real handlers, HTTP and PostgreSQL with mocked Telegram transport, including linked-user assignment and completion. No real Telegram delivery or employee-device receipt is claimed. A real linked employee account must still verify assigned-task receipt and completion, then observe web polling.

## Database preservation and backup

No schema migration was needed. Existing Room, Guest, Stay, StayGuest, CleaningTask, settings and audit models support these changes. The 22-room inventory and staff-only room 9 are preserved.

Before repairs, a PostgreSQL 17 custom-format backup was created at `backups/hotelos-before-workflow-v2-20261125.dump`. SHA-256: `81359941d75de4a275a5609fb4166230e90ae710d129eb3b793b53bf6efdc265`. Its archive listing was verified, and it was successfully restored into a new randomly named disposable PostgreSQL database, which was then dropped. The operational database was not restored or replaced. The local archive is access-restricted and ignored by Git; encrypted off-host retention remains an operational responsibility.

Real operational counts before and after the guarded repair were identical:

| Records | Before | After |
| --- | ---: | ---: |
| Guests | 1 | 1 |
| Stays | 3 | 3 |
| Payments | 0 | 0 |
| Cleaning tasks | 3 | 3 |
| Documents | 0 | 0 |

The two original tasks remain COMPLETED and their stays remain CHECKED_OUT. Repairs changed only the policy, the two justified room cleanliness values, reconciliation task metadata and appended audit records. Existing operational data was preserved. Automated check-ins and cleaning acceptance used disposable data exclusively. Private repair evidence is in ignored `backups/workflow-v2-repair-result.json`.

## Executed quality checks

| Check | Final result |
| --- | --- |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed, all workspaces |
| `npm run db:validate` | Passed |
| `npm test` | 193 passed across 8 suites; 0 failed, 0 skipped |
| `npm run build` | Passed; also executed by final E2E wrapper using isolated `.next-e2e` output |
| `npm run test:e2e` | 7 passed, 0 failed; final run 2.6 minutes |
| `npm run test:redis` with local TEST_REDIS_URL | 1 passed against real Redis; no mocked Redis transport |
| Operational backup/restore | PostgreSQL 17 custom archive successfully restored into a disposable database |

Eleven new native PostgreSQL/HTTP regressions cover direct room-4 registration, companions, concurrent placement/rollback, passport reuse/conflicts, room readiness/staff exclusion, retry payload binding, automatic CLEAN completion and later occupancy safety, cross-date counters/history and guarded reconciliation. Existing permission, timezone, cancelled-task recovery and Telegram-handler tests remain green.

Initial full tests exposed three Phase 5 fixture failures around local midnight: a hardcoded 01:00 arrival was in the future. The fixture now chooses an actual past arrival; all 39 Phase 5 scenarios passed. The initial browser run passed six flows and exposed an outdated keyboard-tab expectation in Phase 4 after adding the Today tab. The expectation was updated; the final complete seven-flow run passed. Lint also encountered third-party JavaScript in a local bot virtual environment; generated environment directories are now excluded. These failures were reproduced and corrected, not skipped.

The E2E command now builds separately from the running development cache. Test fixtures are not production seeds. Docker PostgreSQL and Redis were exercised; application Docker image, full Compose application deployment, HTTPS and GitHub Actions were not verified in this update.

## Screenshots and interface scope

These are actual disposable-data browser captures, not mockups. The premium design, shared components, DESIGN.md and existing artwork are preserved. The drawer scrolls vertically; task tables scroll horizontally on narrow screens.

- [Inline registration — desktop](.impeccable/review/workflow-v2/registration-desktop.png)
- [Inline registration — mobile](.impeccable/review/workflow-v2/registration-mobile.png)
- [Room 4 ready after cleaner completion and polling](.impeccable/review/workflow-v2/ready-room-desktop.png)
- [Completed history — desktop](.impeccable/review/workflow-v2/completed-history-desktop.png)
- [Completed history — mobile](.impeccable/review/workflow-v2/completed-history-mobile.png)

The independent frontend reviewer returned **ship**, scoped to the changed registration and housekeeping UI, with no material UI fixes. All five captures were reviewed; the verdict does not certify deployment or Telegram. The review is recorded in `.impeccable/review/workflow-v2/finish-review.md`. The detector was invoked once, but its tool output was truncated; no clean-detector result is claimed. The incumbent DESIGN.md and design sidecar were preserved because this is an ordinary extension, with no system or artwork replacement.

## Remaining activation and verification

The source and isolated acceptance instances implement outcomes A, B and C. Existing local data repairs are already applied. The existing non-watching API process still runs its previous code, so the new registration/reconciliation routes and counter response require restarting it from its launch terminal (`npm run dev:api`). The web development process picks up source changes. After restart, verify direct registration in the operational application using a genuine arriving guest; do not create test guests in the owner's data.

Live Telegram assignment delivery and completion on a real linked employee account remain manual checks. Full production/deployment gates from earlier reports also remain open. This is not an unconditional success or live deployment report.

Automatic approval review rejected restarting the existing API process with the stated reason “blocked by policy.” The process was left running; no alternative termination method was attempted.
