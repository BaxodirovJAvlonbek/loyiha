# Deployment and recovery runbook

These are reproducible procedures, not a record of a completed deployment. Work against a disposable deployment first. Preserve existing database/Redis volumes; do not use `down -v` or restore over a live database.

## Deployment

1. Install Docker/Compose on the deployment host. Copy `.env.example` to protected `.env` (owner only). Set strong distinct migration-owner and `hotelos_app` runtime credentials, correctly URL-encoded; RUNTIME_DATABASE_URL must use host `postgres` inside Compose. Set NODE_ENV=production, the exact HTTPS WEB_ORIGIN, SITE_ADDRESS and a random INTERNAL_WORKER_SECRET shared only by API/worker. Supply a real Telegram token only for the intended hotel bot.
2. Verify UTF-8 PostgreSQL, available disk/memory, private network/firewall, host time synchronization and backup storage. `docker compose --profile app --profile telegram --profile https --profile ops config --quiet` validates configuration; it does not run services.
3. Back up the existing deployment before migrations. `docker compose --profile app up -d --build` runs migrations, then non-DDL runtime-role provisioning before API readiness. Re-provision permissions after every migration that introduces tables. Application processes must use the runtime role; migration/backup ownership credentials stay restricted to maintenance services. Broad env_file access is host-controlled: do not distribute `.env` to staff or expose container administration.
4. On an empty database only, run the validated room seed with the migration service environment: `docker compose --profile app run --rm migrate npm run db:seed`. The seed validates the confirmed 22 rooms/43 beds, room 9 staff exclusion and refuses mismatched inventory. It is not a production guest fixture.
5. Bootstrap the first administrator using an environment-provided password as described in README. API uses the runtime database role. Create staff through Xodimlar; configure actual hotel branding in Sozlamalar before issuing documents.
6. Start configured worker/proxy: `docker compose --profile app --profile telegram --profile https up -d --build`. Only one polling/all bot process per token. Confirm health/readiness, PostgreSQL/Redis persistence and schema migration state. Verify restart recovery, 04:00/08:00 Asia/Tashkent jobs and durable outbox histories. Run `npm run test:redis` with TEST_REDIS_URL pointing at a dedicated test Redis endpoint; the gate creates/removes only its random queue.
7. From outside the host verify valid HTTPS, redirect, Secure/HttpOnly/SameSite cookies, Origin/CSRF denial, CSP/security headers, role denials and inaccessible `/api/internal/*` including case variants. Verify trusted forwarded IP/rate limiting. PostgreSQL/Redis/API origins must not be publicly exposed.
8. Execute all five browser flows on disposable data; run README live Telegram smoke checks with approved staff accounts; issue actual hotel sample PDFs, verify Uzbek names, A4/80 mm printing and compare receipt amount/reference with its payment. Obtain owner sign-off on templates and retention policy.

## Daily encrypted backups

The dedicated backup image includes PostgreSQL 17 clients and age. Match pg_dump/pg_restore to the actual server major version; local native tests use PG_BIN for PostgreSQL 18.6. Backup contains database-resident PDFs, snapshots, print HTML and logos; no ephemeral document volume is required.

Generate an age recipient/key using age-keygen on a protected operator workstation. Put only the public recipient in BACKUP_ENCRYPTION_RECIPIENT. Keep the private identity separately with tightly restricted access and a recovery copy. Set BACKUP_HOST_DIR, BACKUP_RETENTION_DAYS and BACKUP_OFFHOST_DIR to an actual mounted remote destination. A second local folder is not off-host protection. Verify the mount before each scheduled run and configure retention/versioning on that destination.

Run `docker compose --profile ops run --rm --build backup`. Production mode refuses missing encryption. A successful exit produces an encrypted custom archive and a JSON manifest. The manifest contains counts, document IDs/checksums and an unencrypted-archive SHA-256, not guest/passport fields. Protect it alongside the archive. Failures return nonzero and must alert an operator; configure the host's monitoring rather than assuming a timer creates alerts.

Install `deploy/hotelos-backup.service` and `.timer` in `/etc/systemd/system/`, adjust WorkingDirectory from `/opt/hotelos` to the actual checkout and enable with `systemctl enable --now hotelos-backup.timer`. It runs daily at 02:00 UTC with a bounded random delay and catches missed runs. Inspect timer/service status and journal exit results. Scheduling, encryption and off-host delivery must each be proven on that host.

## Disposable restore verification

1. Copy an encrypted archive/manifest from the off-host destination to a protected recovery workstation. Decrypt with `age --decrypt --identity /protected/identity -o /protected/recovery.dump /protected/backup.dump.age`. Never put the identity or its content in logs.
2. Set DATABASE_URL to an isolated maintenance server with CREATE DATABASE privileges; never use the app runtime credential. Install matching PostgreSQL clients or set PG_BIN. Run `npm run db:restore-check -- /protected/recovery.dump /protected/backup.dump.age.json` from a checkout with its protected `.env`.
3. The checker first verifies archive SHA-256, creates a fresh random `hotelos_recovery_test_*` database, runs real pg_restore, checks twelve business-table counts, every stored PDF hash and active-stay occupancy/capacity/primary-guest integrity, then drops only that generated disposable database. It has no option to overwrite an existing database. A failed checksum does not start a restore.
4. For full application acceptance, perform an additional manual recovery into another explicitly isolated environment: deploy the matching application/migration version, provision its runtime role, verify login, guest/stay/payment/audit/document histories and compare PDF bytes with known issued references. Keep Telegram polling/delivery disabled to avoid sending historical notifications. Record restore duration, data timestamp, RPO/RTO and operator approval before any live cutover.
5. Securely remove temporary decrypted copies under the approved retention policy. Local `npm run test:backup` proves mechanisms with disposable fixtures; it does not prove production keys, remote destination or full-size recovery.

No destructive live recovery/cutover command is provided or executed automatically. Agree a concrete target and recovery plan before replacing a production database.
