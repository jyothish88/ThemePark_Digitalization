# Testing technical requirements 1–8

For each requirement in `project_technical_functionalities.md`, this guide gives:
- **Automated check:** what `scripts/verify-all.mjs` proves.
- **See it yourself:** steps to do by hand.
- **Where to look:** the screen, tool or command that shows the evidence.

Requirements 9 and 10 are slides only (Phase 9).

---

## 0. Before you start

### Everything must be running
Run each command in its own PowerShell window, from `G:\Project`. Commands 1–4 are one-time setup; the rest stay running.
```powershell
pnpm setup
```
```powershell
pnpm infra:obs
```
```powershell
pnpm build
```
```powershell
pnpm web:build --concurrency=1
```
```powershell
$env:ENFORCE_OPENING_HOURS='false'; $env:SIM_SPEED='10'; pnpm stack
```
```powershell
cd apps/shell; npx expo start --web --port 8081 --max-workers 2
```
```powershell
node scripts/serve-static.mjs apps/web-host/dist-web 3300
```
```powershell
node scripts/serve-static.mjs packages/mfe-wait/dist-web 3101
```
```powershell
node scripts/serve-static.mjs packages/mfe-pass/dist-web 3102
```
```powershell
node scripts/serve-static.mjs packages/mfe-dining/dist-web 3103
```
```powershell
node scripts/serve-static.mjs packages/mfe-ops/dist-web 3104
```
```powershell
node scripts/alert-sink.mjs 9099
```
The web host is served from built files (`serve-static`) rather than `pnpm web:dev`, because that uses far less memory.

### Run all the automated checks
```powershell
node --env-file=.env scripts/verify-all.mjs --full --alert
```
- This prints PASS or FAIL for each check and writes **`docs/evidence/verify-report.md`**.
- `--full` adds lint, typecheck and unit tests.
- `--alert` stops ride-svc to prove alerting, then restarts it. This takes about 2 minutes.
- Sign-in is rate-limited to 5 per minute per IP, and the script signs in 3 times. Wait a minute between runs, or it fails with a 429 (which also proves the rate limit works).

### Accounts and passwords
All demo accounts use `DEMO_PASSWORD` from `.env`. Grafana uses `admin` with `GRAFANA_ADMIN_PASSWORD`. To show one without opening the file:
```powershell
(Select-String '^DEMO_PASSWORD=' .env).Line.Split('=',2)[1]
```

| Account | Use |
|---|---|
| `guest@demo.park` | Guest app (has a ticket and a family of 4) |
| `staff@demo.park` | Ops console |
| `kitchen@demo.park` | Kitchen board |

### Tools
| Tool | URL | Use it for |
|---|---|---|
| Guest app (Expo web) | http://localhost:8081 | Requirements 1, 3, 4, 6 |
| Web host + MFEs | http://localhost:3300 | Requirement 2 |
| Ops console | http://localhost:3300/ops | Requirements 2, 6 |
| API docs (Swagger) | http://localhost:4000/docs | Requirement 3 |
| Redpanda Console (Kafka) | http://localhost:8080 | Requirement 6 |
| Debezium status | http://localhost:8083/connectors/parkpal-pg/status | Requirement 6 |
| Grafana | http://localhost:3001 | Requirement 8 |
| Prometheus | http://localhost:9090 | Requirement 8 |

---

## 1. Cross-platform front end (web, iOS, Android from one codebase)

**Automated check:**
- The Expo app in `apps/shell` is served as a web app.
- Metro builds an **Android** bundle and an **iOS** bundle from the same source, about 8 MB each.

**See it yourself:**
1. **Web:** open http://localhost:8081 and sign in as `guest@demo.park`.
2. **Responsive:** make the window narrow, or press F12 → device toolbar → iPhone. The side rail becomes bottom tabs.
3. **Android or iPhone:**
   - In a new terminal, run `pnpm --filter @parkpal/shell start`. If 8081 is busy, accept the offer of another port.
   - Scan the QR code with **Expo Go**. The phone must be on the same Wi-Fi.
   - Sign in. It's the same app and the same screens, running natively.
   - On Android, Expo Go can't receive remote push notifications. That's an Expo limit; the in-app notifications list still works.
4. **Same code:** every screen lives once in `apps/shell/src/app/` and `packages/mfe-*/src/`. There's no per-platform copy.

**Where to look:**
- The Expo terminal prints `Android Bundled … (N modules)` and `iOS Bundled …` when a phone connects.
- The report's section 1 shows the bundle sizes and build times.

---

## 2. Micro frontends + BFF

**Automated check:**
- Four micro frontends (`mfe_wait`, `mfe_pass`, `mfe_dining`, `mfe_ops`) are each built and served on their own port.
- The host reads them from a **runtime manifest**, so they can be swapped without rebuilding the host.
- There are two BFF deployments. The guest BFF has no ops routes, and the ops BFF rejects guests (403) and anonymous callers (401).

**See it yourself:**
1. Open http://localhost:3300, sign in as the guest, and press **F12 → Network**.
2. Click **Explore**, **Passes** and **Dine**. Each loads `mf-manifest.json` and JS from a different port: 3101, 3102, 3103.
3. **Isolation:** stop the dining server (Ctrl+C on the `3103` window) and reload **Dine**. You see an error card, while Explore and Passes still work. Restart it afterwards.
4. **BFF per audience:** open http://localhost:3300/ops and sign in as the guest. You're refused. Then sign in as `staff@demo.park` to get the ops console. It's served by the ops BFF on :4001.
5. **Swap without a host rebuild:** see the steps in `docs/evidence/gate6-mfe-swap.md`.

**Where to look:**
- http://localhost:3300/mfe-manifest.json, which lists each remote and its URL.
- The code: `services/bff/src/app.ts` (one BFF module per MFE) and `apps/web-host/src/remotes.ts`.

---

## 3. BFF API protocol (REST + OpenAPI + Socket.IO)

**Automated check:**
- The OpenAPI 3 contract has 25 paths.
- `/me` and `/explore/home` return typed JSON.
- Bad input gets a 400 with `{code, message, traceId}`.
- A **virtual pass is booked** end to end.
- The Socket.IO channel accepts the JWT.

**See it yourself:**
1. Open http://localhost:4000/docs to browse every endpoint, with request and response schemas.
2. In Swagger, try **POST /auth/login** with the guest account, then click **Authorize** and paste the `accessToken`.
3. Try **GET /explore/home**, **GET /passes/slots?rideId=thunder-loop** and **GET /dining/cafes**.
4. Try **POST /passes** with `{}`. You get a 400 with a readable message and a `traceId`. You can look that ID up in Grafana (requirement 8).
5. In the app: open a ride, tap **Book a pass**, pick a window and confirm. A QR pass appears.

**Where to look:**
- F12 → Network in the app: every call goes to `/api/v1/...`.
- The **WS** tab shows the `/rt` socket and its live messages.

---

## 4. Caching

**Automated check:**
- The BFF response cache gives `X-Cache: MISS` (about 9 ms), then `HIT` (about 3 ms).
- The dining menu uses cache-aside from Mongo into Redis.
- Live waits for 24 rides are held in Redis.

**See it yourself:**
1. In the guest app, press **F12 → Network**, then open **Explore** and reload twice within 15 seconds.
2. Click the `home` request → **Headers**. The first shows `x-cache: MISS`, the second `x-cache: HIT`.
3. Inspect Redis directly:
   ```powershell
   docker exec parkpal-redis-1 redis-cli --scan --pattern 'cache:*'
   ```
   ```powershell
   docker exec parkpal-redis-1 redis-cli hgetall wait:thunder-loop
   ```
   The second shows the current wait (`min`), the queue and a timestamp.
4. Grafana → **4 · Cache** shows the hit ratio per cache.

**Where to look:**
- `services/bff/src/middleware.ts` (`responseCache`).
- `services/dining-svc/src/orders.ts` (the menu cache).
- `services/pass-svc/src/slots.ts` (atomic pass counters in Redis).

---

## 5. Polyglot persistence (SQL + NoSQL)

**Automated check:** counts records in all three stores:
- **PostgreSQL:** rides, users, tickets, pass slots, reservations, orders.
- **MongoDB:** menus, footfall and wait-history time series, notifications, ride status history.
- **Redis:** caches, live waits, rate limits, idempotency, locks.

**See it yourself:**
```powershell
docker exec parkpal-postgres-1 psql -U parkpal parkpal -c "\dt"
```
```powershell
docker exec parkpal-postgres-1 psql -U parkpal parkpal -c "select id, name, status, min_height_cm from rides limit 8"
```
```powershell
docker exec parkpal-mongo-1 mongosh parkpal --quiet --eval "db.getCollectionNames()"
```
```powershell
docker exec parkpal-mongo-1 mongosh parkpal --quiet --eval "db.menus.findOne({}, {cafeId:1, 'categories.name':1})"
```
- **Why each store:** Postgres holds data that needs transactions (bookings must not oversell, and orders must not be lost). Mongo holds flexible documents and high-volume time series (menus, footfall, waits). Redis holds hot data that must be fast (caches, live waits, counters).
- Book a pass or order food, then rerun the Postgres query on `reservations` or `orders`. The new row is there.

---

## 6. Event streaming + CDC

**Automated check:**
- The Debezium connector is RUNNING.
- 12 Kafka topics exist, including the CDC topics `pg.public.*`, plus 6 consumer groups.
- **Live wait updates** reach a socket within milliseconds.
- **CDC push:** staff pauses a ride and the guest's socket gets it in under a second.
- **Order push:** the kitchen moves an order, and the guest gets PREPARING, then READY.

**See it yourself:**
1. **Two windows side by side:**
   - Left: the guest app at http://localhost:8081 → Explore.
   - Right: the ops console at http://localhost:3300/ops as `staff@demo.park` → **Rides**.
2. Pause **Sky Drop** on the right. Within about 1 second it shows **Paused** on the left, with no refresh. Reopen it on the right.
3. **Order push:** as the guest, order food and stay on the tracker page. As `kitchen@demo.park` on **Kitchen**, drag the order to **Preparing**, then **Ready**. The guest page updates live.
4. **See the events in Kafka:**
   - Open http://localhost:8080 → **Topics** → `pg.public.rides` → **Messages**.
   - Pause a ride again. A new CDC message appears with `before` and `after` row images.
   - `waits.updated` streams constantly from the simulator.
5. **Consumer groups:** Redpanda Console → **Consumer Groups** shows each service's lag; it should be near 0.
6. **Weather push:** trigger rain. Water rides pause, and pass holders get a notification:
   ```powershell
   $t = (Select-String '^INTERNAL_TOKEN=' .env).Line.Split('=',2)[1]; Invoke-RestMethod -Method Post -Uri http://localhost:4105/scenarios/rain-storm -Headers @{ 'x-internal-token' = $t }
   ```
   Undo it with the same command, ending in `clear-skies` instead of `rain-storm`.

**Flow:** Postgres change → Debezium reads the WAL → Kafka topic → service and BFF consumers (with dedupe, retries and a dead-letter topic) → Socket.IO → app.

---

## 7. Code review + security scans

**Automated check:**
- The review and scan workflows are configured: CodeRabbit, CodeQL, Semgrep (with a project rule), Gitleaks, Trivy, `pnpm audit` and Dependabot.
- There are no high or critical dependency advisories.
- The API sends security headers.
- Earlier scan evidence is on file.
- With `--full`: lint, typecheck and tests all pass.

**See it yourself:**
1. Read the workflows: `.github/workflows/security.yml`, `.github/workflows/ci.yml` and `.coderabbit.yaml`.
2. Run the checks:
   ```powershell
   pnpm lint
   ```
   ```powershell
   pnpm test
   ```
   ```powershell
   pnpm audit --audit-level high
   ```
3. **Planted-vulnerability demo:**
   - Run `git log --oneline --graph -6`. The `demo/planted-nosql-injection` branch shows the bug, its fix and the merge.
   - The scanner output is in `docs/evidence/gate8-semgrep-planted-finding.txt`.
4. **Security scan reports:**
   - Open `docs/evidence/gate8-zap-baseline.html` in a browser.
   - The summary is in `docs/evidence/gate8-security.md`.
5. **Security headers:** F12 → Network → any API call → **Response headers** shows `content-security-policy`, `strict-transport-security` and `x-content-type-options`.
6. **Rate limiting:** try signing in with a wrong password 6 times in a minute. The 6th answer is **"Too many requests"** (429).

**Not shown locally:** CodeRabbit and CodeQL comments on a real pull request need the repo on GitHub.

---

## 8. Observability + alerting

**Automated check:**
- All 7 services report metrics.
- Request rate, p95 latency and consumer lag are collected.
- Logs in Loki carry trace IDs, and the **same trace is in Tempo** (trace ↔ logs correlation).
- Grafana has 5 dashboards, 7 alert rules and a webhook contact point.
- With `--alert`: ride-svc is stopped and the **"Service stopped reporting"** alert fires in about 70 seconds.

**See it yourself:**
1. Open http://localhost:3001 and sign in as `admin` with `GRAFANA_ADMIN_PASSWORD` from `.env`.
2. Go to **Dashboards → ParkPal**:
   - **1 · Park opening traffic:** requests per second, sockets, bookings.
   - **2 · API golden signals:** traffic, errors and p95 per service.
   - **3 · Kafka & CDC:** connector status, lag, throughput, dead letters.
   - **4 · Cache:** hit ratios.
   - **5 · Business:** waits per ride, bookings, orders, places left.
3. **Make the graphs move:** use the app for a minute, or run a load test:
   ```powershell
   node --env-file=.env scripts/load-seed.mjs 600
   ```
   ```powershell
   k6 run -e VUS=50 -e TICKET_OFFSET=500 infra/k6/opening-rush.js
   ```
   For a 200-user run, restart the backend with `$env:RATE_LIMIT_SCALE='1000'` first.
4. **Logs:** go to **Explore → Loki** and query `{service_name="bff-guest"}`. Expand a line to see its `trace_id`, and click **Tempo** to jump to that request's trace.
5. **Traces:** go to **Explore → Tempo → Search** and open a trace. Each span shows timing across BFF → service → database. Click **Logs for this span** to go back to Loki.
6. **Alerting:**
   - Make sure the `alert-sink` window is running.
   - Stop a service: `Stop-Process -Id (Get-NetTCPConnection -LocalPort 4101 -State Listen).OwningProcess`.
   - In about 70–90 seconds, Grafana → **Alerting → Alert rules** shows *Service stopped reporting* **Firing**, and the alert-sink window prints `FIRING ... ride-svc`.
   - Restart it with `pnpm stack ride-svc` in a new window.
7. **Raw metrics:** in Prometheus at http://localhost:9090, try `parkpal_ride_wait_minutes` or `rate(http_server_request_duration_seconds_count[1m])`.

**Earlier load-test results:** `docs/evidence/gate7-observability.md` (200 users, 25,215 requests, 0 failures, p95 10.6 ms).

---

## Stop and reset
- Press Ctrl+C in each window.
- `pnpm infra:down` stops Docker and keeps the data.
- `pnpm db:reset` resets to the seeded park; it removes test accounts and orders.
