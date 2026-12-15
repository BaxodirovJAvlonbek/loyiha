# Phase 6 acceptance and production readiness

Reviewed 2026-11-11 against the supplied Phase 6 prompt and HotelOS Master Prompt v1.1. This is an implementation report, not approval to operate a production hotel.

## Implemented and locally verified

- Hujjatlar: server-issued departure confirmations, one-transaction payment acknowledgments and separately titled stay payment summaries; guest/room/type/date/number search, paginated history, saved PDF preview/download and browser print action. Stay and guest-history actions use existing records.
- Departure requires CHECKED_OUT plus actualCheckOut. Planned departure never substitutes for actual departure. Receipts require one completed payment belonging to the stay; integer UZS totals come from existing accounting services. Partial payments retain separate references.
- Transactional unique document numbers and payload/actor-bound request keys; concurrent retry tests; render failures roll back number, document and audit together. Explicit replacements require a reason, retain old bytes and link history. Database triggers reject content edits/deletion.
- A4 and 58–100 mm receipt PDFs, default 80 mm; embedded OFL Noto Sans, Uzbek Latin/Cyrillic, wrapping, page numbers and multipage summaries. PDFKit runs on the server without a browser executable. Poppler-rendered A4, narrow and all three long-summary pages were visually inspected. Browser print uses the frozen server HTML, the same issued values and embedded font; browser pagination can differ from the PDF.
- ADMIN hotel profile, required real branding before issuance, secure PNG/JPEG logo processing and durable PostgreSQL storage. Images are bounded, decoded/re-encoded and metadata stripped. Operational times remain read-only.
- ADMIN audit viewer with date/actor/role/action/entity filters, search, sorting and pagination. Response metadata is allowlisted; passwords, sessions, linking codes, passports and arbitrary nested fields are excluded. New events capture the role at insertion; old unknown roles remain unknown. Critical mutation/audit transactions remain coupled.
- Session, Origin, CSRF, RBAC and private-response controls preserved; security headers/CSP added. Public worker paths blocked in Next and Caddy. Separate runtime database role denies DDL, audit mutation and issued-document content mutation. A real runtime-role integration test issues a PDF and proves forbidden operations fail.
- Versioned migration `20261111140000_documents_settings_audit`; existing migrations unchanged. Native tests deploy real migrations in disposable UTF-8 PostgreSQL databases. Windows test database encoding was corrected after a reproduced Unicode failure.
- Real custom-format PostgreSQL backup and disposable restoration, consistent exported snapshot, archive/PDF checksum and table-count checks, active-stay integrity checks, corruption rejection and cleanup. Local rehearsal used official PostgreSQL 18.6 clients matching the native test server.

## Executed quality gates

| Command / check | Observed result |
| --- | --- |
| Baseline before Phase 6 | 151 tests, zero skipped |
| `npm test` | 176 tests, seven suites, zero skipped |
| `npx vitest run tests/phase6.test.ts` after search correction | 25 passed |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm run db:validate` | Passed |
| `npm run build` | Passed for API, bot, web and shared package |
| `npm audit --audit-level=moderate` | Zero vulnerabilities reported |
| `npm run test:backup` with matching PG_BIN | One real backup/restore/runtime-permission integration test passed, zero skipped |
| Original browser regressions | Four existing flows passed after Phase 6 additions |
| Phase 6 browser flow | Passed: settings/logo, receipt retry after lost response, download, print request, checkout/departure, immutable historical bytes, replacement/audit, current breakfast versus frozen snapshot, chef PDF denial |

Final combined browser run passed all five flows after the independent review fix; the settings flow now explicitly verifies that unsaved address edits survive logo upload, removal and re-upload. The existing operational design files were preserved; new screens extend the same labels, blue/slate palette, spacing, controls and table behavior.

Independent frontend verdict: **ship**, scoped to the single scored fix (preservation of unsaved hotel-profile edits during logo changes). The initial full review found the established visual system preserved; the verdict pass was not a new whole-application or deployment certification.

The print test observes a real print-window request with window.print intercepted to avoid an unattended OS dialog. It does not verify a physical printer. Test-only records/clock helpers are confined to the disposable test harness. Production views have no injected demonstration records.

## Implemented, not live-verified

| Gate | Implementation / remaining evidence |
| --- | --- |
| Real Redis/BullMQ | Separate `npm run test:redis` gate and CI Redis service exist. No local Redis server/WSL/Docker available; no successful execution claimed. |
| Telegram | Real grammY handlers tested with external transport mocked. Real token, employee accounts and live delivery/revocation/scheduled jobs still need the README smoke procedure. |
| Docker | Image, migrations, runtime-role provisioning, workers and backup service configured. Docker build/Compose execution not performed here. CI configuration is not a successful CI run. |
| HTTPS | Caddy routing/certificate configuration exists. DNS, certificate chain, Secure cookie, trusted proxy, headers and external worker-path denial need deployed-host verification. |
| Encrypted/off-host recovery | age recipient encryption, protected directories, copy destination, retention and systemd daily timer implemented. Local real restore verified an unencrypted disposable fixture only. Production age encryption/decryption, off-host storage and scheduler execution remain unverified. |
| Recovery objective | Owner must agree RPO/RTO and time a full production-size recovery. A small fixture restore does not establish either objective. |

## Changed source groups

- `prisma/schema.prisma` and new Phase 6 migration: immutable stored documents, counters, captured audit role.
- `apps/api/src/{documents,document-templates,hotel-settings,audit,phase6-api}.ts`, `app.ts`, bundled licensed fonts: rendering, issuance, profile/logo, safe audit and Swagger contracts (0.6.0).
- `apps/web/src/components/{documents,hotel-settings,audit}.tsx`, existing navigation/stay/guest components, binary API helper/proxy, `phase6.css`, layout and Next security headers.
- `scripts/{database-backup,runtime-role}.mjs` and declarations; Compose, Caddy, backup image/lockfile/systemd units, environment template, ignores and CI gates.
- `tests/phase6.test.ts`, `tests/backup.integration.ts`, UTF-8 database helper, browser Phase 6 spec and isolated test-server fixtures; backup Vitest configuration and package scripts/dependencies.
- README, implementation review, this report and operational/retention instructions.

## Security and functional limits

No certified fiscal service/hardware, immigration submission or government certification is implemented. Documents say so; official hotel samples may replace future template versions without rewriting issued copies. Refund/void workflows remain separate pending work.

CSP permits inline Next bootstrap scripts/styles; it is practical hardening, not a nonce-only policy. API throttling remains per-process; add shared storage before running multiple API replicas. API/bot privileged credentials and backup keys need host secret controls and rotation. Database administrators can bypass application restrictions and must be tightly controlled.

Document request keys survive uncertain retries within the open form; closing/reloading loses the in-memory key. Check Hujjatlar before initiating another issuance after a browser restart. More than 1,000 completed payments on one stay is rejected explicitly. Stay chooser shows the first search page; use guest/room search to find older stays. Audit actor selector is capped at 500 accounts; exact actor ID remains available through the API. Browsers/receipt drivers may apply their own margins; perform a real 80 mm printer acceptance test.

See [retention policy](DATA-RETENTION.md) and [deployment/recovery runbook](OPERATIONS.md). No automatic guest, document or audit purge is enabled. Final legal retention periods and an authorized erasure procedure remain owner decisions, not inferred compliance claims.

## Acceptance status

Phase 6 application features and local recovery mechanisms are implemented and tested within the evidence above. Production acceptance remains **open** until the live Redis, Telegram, Docker, HTTPS, encrypted off-host restore, host controls and operational policy gates are recorded with real evidence.
