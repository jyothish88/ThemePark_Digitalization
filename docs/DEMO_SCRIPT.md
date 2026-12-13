# Demo script (5 minutes)

Covers all 10 requirements. Practise it twice; record one run as the fallback video (see the end).

## Before the audience arrives (10 minutes earlier)
Run everything as in `docs/FUNCTIONALITY_TEST_GUIDE.md` part 0, then:
1. Run `node --env-file=.env scripts/verify-all.mjs`. It must show all checks passing.
2. Reset the demo guest so the pass limit isn't hit on stage:
   ```powershell
   pnpm db:reset
   ```
   Then restart the stack (`pnpm stack`) so caches are cold and waits are fresh.
3. Open these, signed in, each in its own window or tab:
   | Window | URL / device | Account |
   |---|---|---|
   | A · phone | Expo Go (scan the QR) | `guest@demo.park` |
   | B · web | http://localhost:8081 | `guest@demo.park` |
   | C · ops | http://localhost:3300/ops | `staff@demo.park` |
   | D · kitchen | http://localhost:3300/ops (second browser profile) | `kitchen@demo.park` |
   | E · Grafana | http://localhost:3001 → dashboard "1 · Park opening traffic" | `admin` |
   | F · GitHub | the `demo/pr-review` pull request | — |
   | G · slides | `docs/slides/ParkPal.pptx` | — |
4. Keep a PowerShell window ready with the rain command (step 5) and the `alert-sink` window visible.

## On stage

| Time | Do | Say | Requirement |
|---|---|---|---|
| 0:00 | Show phone A and web B side by side on **Explore** | "One React Native codebase, running on Android, iOS and the web." | 1 |
| 0:20 | On B, open **Profile → Edit family**, show Mira (98 cm); back on Explore tap the **Everyone can ride** chip | "Rides the youngest can't take drop out, from their heights." | — |
| 0:40 | On A, open **Thunder Loop → Skip the line**, book a window | "The booking goes through the BFF; the seat counter is an atomic Redis counter, so it can't oversell." | 3, 4 |
| 1:00 | On C (ops → **Pass capacity**), show the window's count dropped | "The ops console is a separate micro frontend loaded at runtime, behind its own BFF." | 2 |
| 1:20 | On C, **Rides → Pause** on Sky Drop and confirm; point at A and B | "Postgres change → Debezium → Kafka → socket. Under a second, no refresh." | 6 |
| 1:40 | Reopen Sky Drop | | |
| 1:50 | On A, **Dine → Canyon Grill**, add an item, **Place order** | "Menus are MongoDB documents, cached in Redis." | 4, 5 |
| 2:10 | On D (**Kitchen**), press **Start cooking**, then **Mark ready** | "The guest's tracker updates live, and a notification is sent." | 6 |
| 2:30 | Run the rain command (below); show the water rides pause and the notification | "Weather pauses water rides; pass holders get extended and told." | 6 |
| 2:50 | On E (Grafana), show traffic, p95, cache hit ratio, Kafka lag | "Metrics, logs and traces from every service, linked by trace ID." | 8 |
| 3:20 | Stop ride-svc (command below); after ~70 s show the alert firing and the alert-sink line | "Alerts go to a webhook: Slack, Teams or PagerDuty in production." | 8 |
| 3:40 | On F, show CodeRabbit's review and the Semgrep/CodeQL findings on the planted bug | "Every PR is reviewed and scanned automatically; this one is blocked." | 7 |
| 4:10 | On G, slides **Deployment & scaling** | "Kubernetes in two regions, pre-scaled before opening and lunch, scaled on Kafka lag." | 9 |
| 4:40 | Slides **Legacy turnstiles** | "The old Java gate server sits behind an adapter; it never sees guest traffic." | 10 |
| 5:00 | End | | |

### Commands for the stage
Rain on (and off after the demo):
```powershell
$t = (Select-String '^INTERNAL_TOKEN=' .env).Line.Split('=',2)[1]; Invoke-RestMethod -Method Post -Uri http://localhost:4105/scenarios/rain-storm -Headers @{ 'x-internal-token' = $t }
```
```powershell
$t = (Select-String '^INTERNAL_TOKEN=' .env).Line.Split('=',2)[1]; Invoke-RestMethod -Method Post -Uri http://localhost:4105/scenarios/clear-skies -Headers @{ 'x-internal-token' = $t }
```
Stop ride-svc, and bring it back afterwards:
```powershell
Stop-Process -Id (Get-NetTCPConnection -LocalPort 4101 -State Listen).OwningProcess
```
```powershell
pnpm stack ride-svc
```

## If something goes wrong
| Problem | Fallback |
|---|---|
| Phone can't reach the laptop | Show B only; use Chrome's device toolbar for the phone view |
| Waits show 0 min | The simulated day ended; restart the simulator (`pnpm stack simulator`) |
| "You can hold 3 passes" | Expected after rehearsals; cancel a pass on A or run `pnpm db:reset` |
| Grafana graphs flat | Run `k6 run -e VUS=50 -e TICKET_OFFSET=500 infra/k6/opening-rush.js` for a minute |
| Anything else | Play the fallback video |

Differences from the original plan:
- Card payment is mocked: orders are pay-at-pickup because Stripe keys aren't configured.
- Alerts go to the local webhook sink instead of Discord.

## Recording the fallback video
1. Press **Win + G** to open the Xbox Game Bar, or use OBS Studio.
2. Record the whole table above in one take at 1080p, with your voice.
3. Save it as `docs/evidence/demo-fallback.mp4`. If it's larger than 100 MB, upload it to YouTube (unlisted) or Google Drive and put the link in the README instead, because GitHub rejects files over 100 MB.
