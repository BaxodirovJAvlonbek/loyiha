# HotelOS DEMO remote access alternative

2026-12-15, Asia/Tashkent. **Implemented locally; activation blocked; NOT remotely verified.** No new working public URL exists yet. Existing Cloudflare protection remains unchanged.

## Official research

Selected candidate: **ngrok Free**, for a small synthetic demonstration. Its [free-plan documentation](https://ngrok.com/docs/pricing-limits/free-plan-limits) specifies a stable assigned dev domain, HTTPS certificates, no card or endpoint timeout, 1 GB outbound and 20,000 HTTP requests/month. Quota exhaustion blocks traffic until reset. Normal browser visits have an interstitial; this implementation does not suppress it. This is quota-limited access, not guaranteed uninterrupted hotel operations.

The [official FAQ](https://ngrok.com/docs/faq) explicitly permits enterprise/commercial use under its [Services terms](https://ngrok.com/tos). [Policy pricing](https://ngrok.com/docs/pricing-limits/traffic-policy-unit-pricing) lists Basic Auth and add-headers as free. Only these actions are configured, without depending on trial credit. Use the assigned free development domain, not a paid domain or TCP endpoint.

| Alternative | Official evidence | Assessment |
| --- | --- | --- |
| ngrok Free | Documentation above | Candidate implemented; account, agent and real client verification pending |
| Pinggy Free | [Pricing](https://pinggy.io/): 60-minute timeout and changing random URL | Fails stable unattended access requirement |
| LocalXpose Starter | [Pricing](https://localxpose.io/pricing): no card, but time limits, testing/personal positioning | Duration and hosted commercial eligibility not established; not selected |
| Microsoft Dev Tunnels | [Overview](https://learn.microsoft.com/en-us/azure/developer/dev-tunnels/overview): persistent URLs, identity protection, development/ad-hoc use, public preview without SLA | Possible demo candidate; not activated/tested; not claimed prohibited for all commercial demos |
| Tailscale Personal/Funnel | [Pricing](https://tailscale.com/pricing), [free-plan eligibility](https://tailscale.com/docs/account/manage-plans/free-plans-discounts): Personal is noncommercial | Existing Tailscale must remain unchanged; no assumption of free commercial eligibility |

No conclusion is made that every free provider is impossible. Guaranteed availability beyond free quotas requires relaxing the no-paid-service requirement. Vendor-supported endpoint security requires upgrading Windows 7/Chrome 109. Those constraints have not been silently relaxed.

## Implementation and security

Separate SETUP/START/STOP/STATUS-HOTELOS-DEMO-NGROK.bat files use the existing demo-only Windows Job supervisor and named-pipe lifecycle. A different running demo provider is refused. Production shortcuts, Tailscale configuration and Telegram are unchanged. No npm dependency was added.

Only the isolated synthetic database is eligible: Compose project hotelos-demo, database hotelos_demo, loopback port 55432. Existing ownership guards and volume preservation remain. No production account, password, database, migration or seed was changed. DEMO polling and scheduling stay disabled.

The gateway remains closed until the real public endpoint rejects anonymous access with the expected Basic Auth challenge and an authenticated probe reaches the closed gateway with a private edge proof. Public authenticated HTML readiness must also succeed before reporting ready. There is no unprotected fallback.

The outer access password is generated separately from HotelOS credentials. Exact HTTPS Origin/Host, same-origin requests, application authentication and CSRF remain enforced. Edge credentials/proof and production cookies are not forwarded to Nest. Existing application session cookies retain Secure, HttpOnly and SameSite protections, with their existing eight-hour lifetime. No Cloudflare token is extended. HotelOS logout revokes its application session; browser Basic Auth caching is separate, so close the browser profile on shared computers.

Private account/config/policy files inherit owner/SYSTEM-only ACLs. Secrets are absent from process arguments and logs. Connector logging retains fixed error codes instead of raw request/configuration output. Agent inspection, remote management and global config inheritance are disabled by generated config. Actual agent validation is still pending.

## Actual blocker

The officially downloaded agent had a valid ngrok signature, but Windows Application Control blocked execution with “Malicious binary reputation”; later the binary was absent. No security exception or alternate execution workaround was used.

The vendor [recommends Microsoft Store](https://ngrok.com/download/windows) for this distribution issue. Official app: [9MVS1J51GMK6](https://apps.microsoft.com/detail/9mvs1j51gmk6). `winget install --id 9MVS1J51GMK6 --source msstore --disable-interactivity` exited 1: package agreements were not agreed to; operation cancelled. No agreements were accepted automatically. The helper now discovers the trusted Store package and executes it in its installed location, without downloading a replacement executable.

The ngrok login page was opened, but no signed-in ngrok account was available. No new account/terms were accepted. No real authtoken or assigned domain has been configured. User acceptance of Store agreements and, if needed, free-account terms is required before proceeding. Do not send credentials in chat.

## Actual test results

| Check | Result |
| --- | --- |
| npm.cmd run lint | PASS, exit 0 |
| npm.cmd run typecheck | PASS, exit 0 |
| npm.cmd run test:demo:transport | PASS: 32 tests, zero failures |
| Exact origin, edge proof, CSRF forwarding, private paths, credential stripping | PASS in local HTTP fixtures; not real ngrok |
| ES2018 syntax and unsupported-feature checks | PASS; not a physical Chrome 109 test |
| Windows Job closes owned descendants | PASS local integration test |
| Wrong-provider duplicate startup | Rejected while existing Cloudflare demo continued |
| Existing demo | Cloudflare infrastructure reports ready; this does not establish durable email authentication |
| Production API/web/bot | Previously observed PIDs 5124/5640/17844 still present |
| Existing DEMO-LOGIN.txt | Present; owner/SYSTEM-only ACL, password not printed |
| Standalone agent execution | BLOCKED by Windows |
| Store installation | CANCELLED: agreements not accepted |
| Real agent configuration/policy validation | NOT RUN |
| Real public rejection/login/dashboard/rooms/session/logout | NOT RUN; no success claimed |
| Live ngrok start/stop/restart and record preservation | NOT RUN |
| Physical Windows 7/Chrome 109 browser | NOT RUN |

Full database/browser tests were not rerun because they reserve the currently running demo API/gateway ports. Transport tests use ephemeral fixtures and synthetic data. No production database was used for testing.

## Startup after approval and prerequisites

1. Install the official Store app on Windows 11 after reviewing its license. If Windows also blocks that package, stop and consult the administrator; preserve system protections.
2. Sign into a free ngrok account. Use its assigned HTTPS dev domain and authtoken, without a card, paid upgrade or purchased domain.
3. Run SETUP-HOTELOS-DEMO-NGROK.bat. It checks the Store package, asks for the domain and hidden token, generates private access credentials and starts no tunnel. Existing configuration is not overwritten automatically.
4. When ready to switch, stop only the old demo using STOP-HOTELOS-DEMO.bat. Leave production/Tailscale/Telegram running.
5. Use START-HOTELOS-DEMO-NGROK.bat, STATUS-HOTELOS-DEMO-NGROK.bat and STOP-HOTELOS-DEMO-NGROK.bat. Shutdown preserves the demo volume.
6. Current URL: .hotelos-demo/URL.txt. Outer credentials: .hotelos-demo/DEMO-ACCESS.txt. Separate demo_reception credentials: .hotelos-demo/DEMO-LOGIN.txt. Share privately with authorized users only.

## Required real acceptance

Validate the signed Store agent configuration first. On its actual public HTTPS URL, prove absent/wrong outer credentials are rejected; authorized demo_reception login succeeds; dashboard and 22 synthetic rooms load; reload and at least five minutes preserve the session; logout prevents authenticated API access. Inspect cookie flags and CSRF rejection without recording cookie values. Test duplicate startup and safe restart with unchanged synthetic records and assigned URL.

Repeat these browser flows on the physical Windows 7 SP1/Chrome 109 computer with normal certificate validation. Browser standards and TLS compatibility are design expectations, not verified device compatibility or a vendor security-support promise. No successful remote implementation is claimed until these checks pass.
