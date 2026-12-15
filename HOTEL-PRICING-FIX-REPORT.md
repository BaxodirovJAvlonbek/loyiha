# HotelOS room pricing and payment workflow fix

Review date: 12 December 2026, Asia/Tashkent. Scope: the attached Room Pricing and Payment Workflow Fix; preserve the current hotel interface and Telegram integration.

## Proven root cause

Read-only inspection of the operational database found room 11's default `Room.nightlyRate` was `0`; 19 sellable rooms had a zero default. Room 11 was occupied at inspection, so it was not used for a live registration experiment. The old new-guest drawer rendered the nightly price with `readOnly`; existing-guest check-in also offered no agreed-price input. Both backend entry points used the room default unconditionally. This was a combination of unset defaults, a read-only interface and a missing backend override, rather than a currency input state defect alone.

No operational room prices, guests, stays or payments were changed. No hotel tariffs were invented. Disposable fixtures use explicit test tariffs. Room 9 remains staff-only; room 3's deliberate maintenance restriction is preserved.

## Implemented behavior

- ADMIN and RECEPTIONIST can enter an agreed positive integer UZS rate in both new-guest and existing-guest room check-in. A configured default is prefilled. A zero default leaves the agreed input empty and displays a configuration notice.
- The input shows grouping spaces when blurred and raw editable digits while focused. It supports typing, backspace, clearing and replacement. The API accepts decimal strings, rejects negative/decimal/non-numeric/zero/excessive amounts, and caps rates at the existing room-rate bound of 1,000,000,000,000,000 UZS. Frontend grouping is removed before submission.
- ADMIN room settings label the permanent tariff **Standart bir kechalik narx**. Zero-rate sellable room cards display **Standart narx sozlanmagan**. A positive agreed override works even when the room default is zero.
- The backend independently calculates the total with the existing Asia/Tashkent day counting and 12:00 planned-departure policy. A client total is rejected. The agreed rate is saved in `Stay.nightlyRate`; `Room.nightlyRate` is unchanged. Later tariff edits cannot rewrite prior stay prices. Existing stay-departure edits continue to use the saved stay rate.
- New accidental free stays are rejected; this form does not introduce complimentary stays. Historical zero-price stays are not rewritten.
- The registration section distinguishes default tariff, agreed rate, nights, estimated total, paid amount and remaining balance. After successful check-in, the same drawer exposes the existing stay account/payment component with the authoritative saved amounts.
- Unpaid, partial and full payments use the existing ledger service. **Hozir to‘langan summa**, **To‘lov turi**, Naqd pul and Plastik karta are shown. A real-payment confirmation is required in this check-in payment form. Check-in itself creates no payment.
- Guest/check-in and payment are separate transactions. A payment failure leaves a valid unpaid stay, with retry through the existing payload-bound UUID payment request. The existing stay lock, duplicate prevention, overpayment rejection, payment history, receipt and audit paths are reused. There is no new parallel payment service.
- Arrival is displayed deterministically as `dd.mm.yyyy, HH:mm` in Asia/Tashkent. The reported literal `M12` was not reproduced locally: the old formatter produced `12-dek, 2026, 00:37` for the sample timestamp. This scoped display change does not alter server timestamps or hotel duration rules.

## Models, business rules and changed files

No migration is needed: `Room.nightlyRate`, `Stay.nightlyRate`, `Stay.totalAmount` and the existing payment/audit models already support this change. No seed, database reset or Docker volume operation was performed on operational data.

| Source | Change |
| --- | --- |
| `apps/api/src/hotel.ts` | Agreed-rate validation and API contracts; shared locked placement stores the selected rate, computes total and records rate/default/nights in check-in audit metadata. |
| `apps/web/src/components/check-in-pricing.tsx` | Shared editable UZS input, rate state/validation, local arrival formatter and live estimate section. |
| `apps/web/src/components/rooms.tsx` | Both check-in paths send the agreed rate; same-drawer post-check-in payment; explicit default-tariff labels and zero-rate indicators. |
| `apps/web/src/components/finance.tsx` | Existing payment/account component gains scoped check-in labels, saved rate/duration and real-payment confirmation. |
| `tests/phase4.test.ts` | Twelve additional native PostgreSQL/HTTP pricing and financial scenarios, including six invalid-rate cases. |
| `tests/api.test.ts`, `tests/e2e-server.ts` | Explicit positive test tariffs in disposable fixtures; production seed unchanged. |
| `tests/e2e/zz-pricing.spec.ts` | Editable zero-default room 11, estimates, saved rate, unpaid/partial/full payments, historical preservation and real checkout/cleaning. |
| Existing Phase 2/5, redesign and V2/V3 browser specs | Scope validation lookup, move cursor away from toast hover, and explicitly acknowledge unpaid checkout for positive-priced fixtures. |

Room readiness, capacity, guest registration uniqueness, staff-only and maintenance restrictions still run inside the existing check-in path. Planned departure never releases a room. Telegram bot handlers, scheduling, credentials and the owner's running bot were not changed.

## Executed verification

| Check | Actual result |
| --- | --- |
| `npm.cmd run lint` | Passed. |
| `npm.cmd run typecheck` | Passed, including the final browser setup adjustment. |
| `npm.cmd run db:validate` | Passed. |
| `npm.cmd test` | 223 passed across eight suites, zero failures/skips. |
| `npm.cmd run test:redis` with local disposable queue | One real Redis integration test passed. |
| `npm.cmd run build` | Passed through the E2E wrapper: API, bot, shared package and production Next.js build. |
| `npm.cmd run test:e2e -- zz-pricing.spec.ts` | Standalone pricing workflow passed before screenshot/setup refinements. |
| Full `npm.cmd run test:e2e` | Nine workflows passed, zero failures/skips, 3.9 minutes. Covers Phases 2–6, redesign, V2/V3 turnover and pricing. |

The first native test run exposed invalid-string conversion to BigInt returning HTTP 500. The validator was fixed to guard conversion; the complete 223-test rerun passed. Earlier browser attempts exposed ambiguous validation text, paused toast dismissal under the pointer, missing explicit debt acknowledgment in fixtures, and room 11 still occupied by an earlier scenario. Test selectors/capture helpers and disposable setup were corrected; no assertion was skipped. One earlier browser run was interrupted and is not counted as a completed run. A subsequent run completed with eight passes and one pricing fixture failure, which motivated normal checkout/cleaning setup.

## Visual evidence and review

The following final captures were opened and validated after the successful full regression. The document is at the top; the fixed drawer is independently scrolled to the named section. Content beneath the viewport boundary in a full-page image is the underlying room page.

- [Editable pricing, desktop](.impeccable/review/pricing/editable-desktop.png): zero default, agreed 130,000 UZS, three nights, 390,000 UZS total.
- [Editable pricing, mobile](.impeccable/review/pricing/editable-mobile.png): 390 × 844 viewport, same pricing and balance, no horizontal overflow.
- [Partial payment, desktop](.impeccable/review/pricing/partial-payment-desktop.png): 100,000 UZS recorded, 290,000 UZS remaining, confirmation and history visible.

The independent fresh-context UI finish reviewer returned **ship**, with no material findings in this pricing/payment extension. All three captures were accepted as valid. [Five-section review](.impeccable/review/pricing/finish-review.md). This verdict covers the supplied UI source and captures; it does not certify the live API, Telegram or production deployment. The existing DESIGN.md, design sidecar, shared typography, spacing, controls and drawer patterns are retained. No replacement visual world or new decorative assets were introduced. The pricing-task detector ran once and returned `[]` at `.impeccable/review/pricing/detector.json`.

## Activation and remaining limitations

Follow-up on 12 December, during centralized tariff implementation: the owner confirms negotiated pricing works, and read-only `/docs-json` inspection now exposes `nightlyRate` on the running check-in API. The earlier pricing activation uncertainty below is resolved. The separate tariff feature adds new routes and has its own code-reload status in [the tariff report](HOTEL-TARIFF-MANAGEMENT-REPORT.md).

The owner's Telegram connection is reported working by the owner. Automated chef/housekeeper regressions are covered; this task does not claim a new live Telegram delivery test.

At the initial pricing handoff, local API activation was pending: after the owner's first restart confirmation, port 3001 was still served by process 20652, started at 00:10 before the 00:51 pricing source change, and its Swagger contracts omitted `nightlyRate` in both check-in routes. Readiness was HTTP 200, which alone did not prove the new code was loaded. A further manual API restart was requested; the follow-up above resolves this historical status. Automatic approval review previously rejected stopping the API with “blocked by policy”; the agent did not stop it or the bot.

In the API launch terminal, stop the API with Ctrl+C, then:

```powershell
Set-Location D:\bmi\loyiha
npm.cmd run dev:api
```

Leave the working Telegram bot running. `dev:api` is not a watch command. The development web server picks up frontend source changes; if the web server serves a production build, rebuild with `npm.cmd run build` and restart its existing web launch command. Acceptance builds use a separate `.next-e2e` directory.

Actual default tariffs remain an ADMIN configuration task because the owner has not supplied them. Zero-default rooms can immediately use an agreed positive rate after the API update is active. Do not check guests into the occupied real room 11 merely to demonstrate this fix.
