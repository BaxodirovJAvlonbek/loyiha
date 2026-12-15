# HotelOS — Google AI Studio deployment

Date: 2026-12-15, Asia/Tashkent. Status: DEPLOYED; actual public HTTPS authentication/API checks passed. Browser dashboard acceptance and Windows 7 testing remain.

## Final confirmed deployment

Working URL: https://orom-hotelos-demo-831916683267.asia-southeast1.run.app

AI Studio now displays `loyiha is published!`, Status Ready, and that exact App URL. Cloud Run logs confirm revision `orom-hotelos-demo-00002-fzm` started real NestJS and Next.js on port 3000, with SQL proxy ready, successful startup probe, and service Ready=True at 18:39:58Z. This supersedes the earlier failure states below. The unused .ai.studio candidate is not the working published URL.

Independent checks against this real public HTTPS host passed twice using the existing protected demo_reception credential artifact without printing passwords or session/CSRF tokens:

- GET / returns HotelOS HTML; the real browser renders the login form.
- /health/ready returns HTTP 200 and connected readiness.
- Anonymous /api/auth/me returns 401 JSON.
- Foreign Origin login returns 403; incorrect password returns 401.
- Correct demo_reception login returns 201 with RECEPTIONIST identity.
- Actual Set-Cookie includes HttpOnly, Secure and SameSite=Strict.
- Two subsequent authenticated session requests preserve identity; /api/rooms returns all 22 synthetic rooms.
- Receptionist /api/users returns 403; logout without CSRF returns 403.
- Valid logout returns 201 and the revoked session subsequently returns 401.
- Published CSP frame-ancestors and nosniff header are present.

These are actual remote HTTP checks, not localhost or mock tests. They do not substitute for clicking through an authenticated browser dashboard, testing browser cookie persistence, PDF interaction, or real Windows 7 / Chrome 109 acceptance. The deployed login tab was left open. Credentials: `.hotelos-demo/CLOUD-DEMO-LOGIN.json`; this exact file was verified against the public service.

## Confirmed results

- Repository uploaded to https://github.com/BaxodirovJAvlonbek/loyiha at baseline commit 9acce2ecf1371476a8a8bb09d63c16cead712079. Private runtime directories, environment files and database backups were excluded.
- AI Studio app: https://aistudio.google.com/apps/06fb16f3-46d8-4c87-9131-527b59253cb6 . Existing Cloud SQL integration displays Enabled, isolated project braided-bee-82bjt, instance ai-studio-06fb16f3, asia-southeast1. Separate Firestore was not enabled.
- Owner-approved free setup used the Starter Tier flow. No card, paid model upgrade, billing account or paid domain was added through this workflow.
- The imported source initially contained in-memory database and API mock fallbacks. A later actual source export confirms real PrismaPg SQL_* connection handling, no database mock fallback, and a Next proxy that returns 503 on upstream failure.
- The real HotelOS login interface rendered in the AI Studio HTTPS preview. This alone does not establish successful public authentication.
- An authenticated encrypted envelope carrying the existing cloud DEMO account was successfully decrypted locally. Credentials are in `.hotelos-demo/CLOUD-DEMO-LOGIN.json`, ignored by Git and accessible only to the owner and SYSTEM through inherited private-directory ACLs. No password was printed. The file identifies demo_reception, role and isolated instance. It is not proof that a later separate published SQL database has the same account/password.

## Reproduced public deployment failures and fixes

1. Public Publish failed with missing Prisma exports (Prisma, CheckoutReportStatus) and missing Database model/$transaction types. Fresh build lacked the generated client. Added root postinstall `prisma generate` and prebuild `npm run db:generate && npm run build -w @hotel-os/shared` in both local source and the saved cloud package. Generation does not apply migrations or seed data.
2. A subsequent actual Publish reached artifact creation but failed at 2026-12-15T18:26:31Z: `Build artifact is too large to publish. Upload limit of 250000000 bytes has been reached.` The UI explicitly reported the 250 MB production publishing limit.
3. In the isolated cloud copy only, added postbuild `npm prune --omit=dev --ignore-scripts`, retained TypeScript as a runtime dependency for Next config loading, and moved drizzle-kit to devDependencies. This is a packaging attempt; size reduction and public runtime remain unverified until a successful provider build.
4. Actual exported server source rejected the chosen public hostname in APP_URL validation. Cloud server now permits exactly `https://orom-hotelos-demo.ai.studio` alongside its expected project-specific preview host, and includes that exact public origin in API origin validation. No wildcard CORS or disabled CSRF was introduced.
5. Earlier Next dev/prod build output collisions caused ENOENT manifests and HTTP 500. The cloud source now uses separate .next-development/.next-production/.next-typegen directories. A subsequent preview rendered the real login page again.

The candidate public address https://orom-hotelos-demo.ai.studio/ returned HTTP 404 in an independent HTTPS check after these attempts. It must NOT be presented as a working URL. A retry of the saved smaller package was submitted; its final provider result must be inspected.

### Confirmed subsequent provider results

- At 18:30:46Z, real Next production compilation completed with exit 0, then npm prune failed with `Cannot read properties of null (reading 'matches')` in the Bun-installed workspace.
- Replaced that cleanup in the cloud copy with guarded removal of only generated dependency/build-cache paths under the Linux `/app` workspace, followed by `bun install --production --ignore-scripts` and explicit client generation. Retained Prisma CLI and TypeScript for required generation/config loading. No database or document/data directories are removed.
- This production-only build passed artifact creation and created the actual Starter Tier Cloud Run service `orom-hotelos-demo`, revision `orom-hotelos-demo-00001-2z7`. Thus the earlier 250 MB limit was overcome for this artifact.
- Real Cloud Run logs at 18:35:25Z show SQL proxy ready, Node 22.23.5 starting, then `APP_URL does not match the expected applet identity`. This is an application startup failure, not a reason to extend health-check timeouts.
- Cloud Run showed the actual service URL `https://orom-hotelos-demo-831916683267.asia-southeast1.run.app`. Saved an exact additional allowlisted origin for that provider-assigned host while preserving the fixed isolated SQL instance guard and exact API origin checks. A corrected revision was submitted through the existing free publish flow; its final result remains to be inspected.
- Independent browser navigation and the private HTTPS regression runner both confirmed that the .ai.studio address still returned 404 before this corrected revision. No credentials were transmitted by that runner because its public-page preflight failed.
- GitHub main now contains the tested local lifecycle fix and this report (initial follow-up commit 6b01b7401a2fc93d0fa660716e00018871569879). Unverified cloud-only application/packaging edits have not overwritten the production source on main.

## Actual local verification

These results apply to the local repository lifecycle fix, not automatically to the modified cloud copy:

| Check | Actual result |
| --- | --- |
| npm.cmd run db:generate | PASS, Prisma Client 7.10.1 generated |
| npm.cmd run lint | PASS, exit 0 |
| npm.cmd run typecheck | PASS, all workspaces and tools, exit 0 |
| npm.cmd test | PASS, 12 files, 261 tests, exit 0 |
| git diff --check | PASS |
| Credential/runtime files ignored by Git | PASS |
| Public candidate HTTPS GET / | 404, NOT READY |
| Working Cloud Run HTTPS login/session/22 rooms/logout/security regressions | PASS, real remote host |
| Working Cloud Run browser login page | PASS, rendered in Chrome |
| Authenticated browser dashboard/rooms/reload/logout | NOT VERIFIED |
| Real Windows 7 / Chrome 109 cloud acceptance | NOT VERIFIED |

Vitest emitted pg concurrent-query deprecation warnings; tests passed. No production database migration, reset or seed was run.

## Evidence and limitations

The cloud assistant reported successful SQL readiness, real demo_reception login/session/logout, 22 rooms, database trigger rejection, compilation and lint/typecheck. Those are assistant-executed cloud-runtime checks and have NOT been counted as independently verified public browser acceptance.

Actual later export `loyiha (2).zip` contained nonempty server.ts (6782 bytes), next.config.ts (1362 bytes), auth.ts (4750 bytes) and cloud-demo-seed.ts (10869 bytes). It included the saved Prisma build lifecycle and production-only prune script. It contained no .env or credential artifact. A private review copy is `.hotelos-demo/cloud-review/saved-source-20261215.zip`; unverified cloud application changes have not overwritten GitHub main.

Source inspection confirms cloud startup checks the expected SQL instance identity, rejects generic DATABASE_URL-only cloud startup, refuses seeding an existing unmarked database, and disables bot/Redis/worker configuration. Production auth cookies are Strict, HttpOnly and Secure where HTTPS; preview-only partitioned None cookies require an explicit non-production preview flag. These source findings still require actual published-host tests.

The cloud dev container previously had filesystem/control-plane timeouts and incomplete zero-byte exports. It later recovered enough to export nonempty source and an encrypted owner envelope. Both free editor models used in this session subsequently reached daily quota limits; no paid upgrade was selected. Manual source edits and Save remained available.

## Remaining acceptance work

1. Complete authenticated browser dashboard, room navigation, page reload and logout using the protected credential file. Real remote HTTP authentication, cookie attributes, room inventory, Origin/CSRF/RBAC rejection and session revocation have passed.
2. Independently verify published SQL constraint rejection; earlier cloud assistant reports are not counted as independent public database tests.
3. Verify PDF generation/download and acceptance on the actual Windows 7 / Chrome 109 computer. Keep all data synthetic.

## Preserved systems

Local production API PID 5124, web PID 5640 and bot PID 17844 remained present at the last process check. No production database records/passwords, Tailscale settings, Telegram configuration or desktop shortcuts were changed. No production credentials or guest data were uploaded. No Cloudflare authentication was bypassed.

## Official references

- https://aistudio.google.com/docs/aistudio-deploying
- https://docs.cloud.google.com/docs/starter-tier
- https://docs.cloud.google.com/sql/docs/postgres/ai-assisted-coding-and-cloud-sql

Starter Tier quotas can pause operation until reset. Cloud SQL Developer Edition does not provide enterprise backup/recovery or high availability. This workflow has not established production-hotel readiness.
