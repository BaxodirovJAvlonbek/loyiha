# HotelOS: Windows startup

Use the shortcuts on your desktop:

- **HotelOS — Ishga tushirish**: starts/reuses Docker, PostgreSQL, Redis, API, web and the configured Telegram bot/worker, then opens http://localhost:3000.
- **HotelOS — To‘xtatish**: gracefully stops managed application services, then stops the two HotelOS containers. It preserves records, containers and volumes, and leaves Docker Desktop running.
- Double-click `STATUS-HOTELOS.bat` in the project folder to see readiness and sanitized diagnostic messages.

The project can be launched from another working directory: each batch file finds its adjacent `scripts/windows/HotelOS.ps1`, which resolves the project root itself. Do not copy the batch file alone to the desktop; use the shortcut. If you move the project, run `INSTALL-HOTELOS-SHORTCUTS.bat` from its new location.

## One-time handoff from old terminals

Old manual launch processes do not have the new authenticated local shutdown channel. START safely detects/reuses them and refuses to start a second bot. STATUS labels bot connectivity as **UNVERIFIED**, rather than claiming it is connected. STOP deliberately refuses to force-kill untracked processes and leaves PostgreSQL/Redis running while an old application remains.

For full one-click ownership, press Ctrl+C once in the old API, web and bot launch terminals. Leave Docker Desktop open. Then use **HotelOS — Ishga tushirish**. Subsequent START/STOP operations use managed processes. No password, administrator, migration, seed or tariff setup is run.

Managed API/web bind to `127.0.0.1`. Normal START builds the frontend into `.next-hotelos` and runs `next start` without HMR; an already healthy production instance is reused. Build failures abort startup with sanitized diagnostics. `npm.cmd run dev:web` remains a separate development workflow and also binds to loopback. The launcher sets local internal URLs and the exact localhost/Tailscale browser origins (or explicit `WEB_ORIGINS`), and uses `npm.cmd` with one combined `BOT_MODE=all` bot/worker process without rewriting `.env`. A managed development server is stopped gracefully before production replacement; an exposed wildcard listener is rejected. A token and an internal worker secret of at least 32 characters must be configured. Missing optional configuration is explicitly reported as disabled; malformed configured credentials are errors. Configuration changes require stopping/starting managed processes so that they reload `.env`.

## Status and failures

The launcher uses Docker Engine responses, container health checks, API readiness, the actual HotelOS HTML page, authenticated local runtime channels, successful Telegram `getMe`/polling and the worker's Redis readiness. A running process alone is not proof of a successful Telegram connection. Recent failed worker jobs are reported as failures until the relevant job succeeds.

Readiness timeouts: Docker Engine 180 seconds, containers 120 seconds, each application 120 seconds, graceful shutdown 90 seconds. Delays only space actual readiness probes; they do not substitute for checks. START/STOP are serialized across double clicks. A conflicting port is reported; unrelated processes are never killed. On partial startup failure, healthy services are left available for diagnosis and the result is not reported as all ready.

Logs are in `logs/`, separated into `api-YYYY-MM-DD.log`, `web-YYYY-MM-DD.log`, `bot-YYYY-MM-DD.log` and `startup-YYYY-MM-DD.log`. Timestamps are UTC. Passwords, known secret values, database/Redis URLs, bearer credentials and Telegram token patterns are redacted. Oversized partial lines are suppressed rather than leaking split credentials. Logs and `.hotelos/` are ignored by Git and Docker builds. Local control credentials are restricted to the current Windows user and SYSTEM; they are not HTTP endpoints.

`HotelOS job failed: OUTBOX` now includes only an allowlisted code, safe job type/id, attempt count, timestamp and safe internal operation:

| Code | Check |
| --- | --- |
| `API_AUTH_REJECTED` | API and bot must load the same `INTERNAL_WORKER_SECRET`; restart stale launch processes. Do not paste the secret into logs/chat. |
| `API_UNAVAILABLE` / `API_HTTP_500` | Check API readiness and sanitized API logs. |
| `ECONNREFUSED` / `ETIMEDOUT` / `ENOTFOUND` / `TELEGRAM_NETWORK_ERROR` | Check Docker/Redis/API availability, internet connectivity and configured private addresses. |
| `TELEGRAM_POLLING_CONFLICT` | Another polling instance uses this token. Stop the old terminal; do not repeatedly launch bots. |
| `TELEGRAM_TOKEN_REJECTED` | Check the protected token configuration. |
| `TELEGRAM_RATE_LIMIT` | Telegram requires a retry delay; existing delivery/retry rules remain in effect. |

No raw Telegram error descriptions, request payloads, recipient IDs, guest details or authentication headers are added to job diagnostics. An uncertain delivery remains uncertain; startup automation does not resend or rewrite financial/hotel records itself.

## Optional Windows sign-in startup

**Not enabled automatically.** Double-click `ENABLE-HOTELOS-AUTOSTART.bat` only if wanted, then type `YES` at its explicit prompt. It creates a shortcut in the current user's Startup folder; no administrator task/service or registry autorun is added. `DISABLE-HOTELOS-AUTOSTART.bat` removes only the matching HotelOS shortcut. Installing desktop shortcuts does not enable sign-in startup.

If desktop shortcut creation is unavailable: right-click `START-HOTELOS.bat` → Send to → Desktop (create shortcut), name it **HotelOS — Ishga tushirish**; repeat for STOP with **HotelOS — To‘xtatish**. Existing `assets/hotelos.ico` is used if present; otherwise the Windows PowerShell application icon is used.

For unattended diagnostics, batch wrappers accept `--no-pause`. For tests without opening a browser:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File D:\bmi\loyiha\scripts\windows\HotelOS.ps1 -Action Start -NoBrowser
```

Use [STARTUP-AUTOMATION-REPORT.md](../STARTUP-AUTOMATION-REPORT.md) for actual executed results and remaining live acceptance limitations.

## Private remote access

Use [HotelOS over Tailscale](https://javlonbee.tail410de4.ts.net) from authorized employee devices. START/STATUS verify the existing private HTTPS Serve proxy and disabled Funnel; they do not change tailnet access policy or expose raw ports. See [TAILSCALE-INTEGRATION-REPORT.md](../TAILSCALE-INTEGRATION-REPORT.md) for device authorization, actual live tests and remaining physical-device checks. Local browser access remains http://localhost:3000.
