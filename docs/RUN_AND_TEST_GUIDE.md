# ParkPal: run, use and test guide

This guide walks through running the whole system on one Windows machine. You then use it as a guest (on web and on a phone) and as staff, and check each feature works. Allow about 15 minutes for the first setup and about 45 minutes for the full walkthrough.

All commands run in PowerShell from the repo root (`G:\Project`) unless a step says otherwise.

---

## Part 1: One-time setup

### 1.1 Install the tools
| Tool | Check it's installed | Notes |
|---|---|---|
| Node.js 22+ | `node -v` | |
| pnpm | `pnpm -v` | `npm i -g pnpm` |
| Docker Desktop | `docker info` | Give it **at least 6 GB of memory** (Settings → Resources) for the observability tools |
| Expo Go (phone) | App Store / Play Store | Only for the mobile part. It must support **Expo SDK 58** |
| k6 (optional) | `k6 version` | Only for load tests: `winget install GrafanaLabs.k6` |

### 1.2 Install packages and create the infrastructure
```powershell
pnpm install
```
```powershell
pnpm setup
```
`pnpm setup` does all of this:
1. Creates `.env` with random secrets, including **`DEMO_PASSWORD`** (the demo accounts' password) and **`GRAFANA_ADMIN_PASSWORD`**. It never overwrites an existing `.env`.
2. Starts Postgres, Mongo, Redis, Redpanda (Kafka) and Debezium in Docker, and waits until they're healthy.
3. Creates the database tables and seeds the custom park: 24 rides, 9 cafés, the map, pass windows and demo accounts.
4. Creates the Kafka topics and registers the Debezium CDC connector.

To see the demo password, open `.env` and look for `DEMO_PASSWORD=`.

### 1.3 Start the observability tools (optional but recommended)
```powershell
pnpm infra:obs
```
This adds the OTel collector, Prometheus, Loki, Tempo and Grafana.

### 1.4 Build
```powershell
pnpm build
```
It should end with `Tasks: 11 successful`.

---

## Part 2: Start the application (each session)

Open **four PowerShell terminals** in `G:\Project`.

**Terminal 1: backend (7 services)**
```powershell
$env:ENFORCE_OPENING_HOURS='false'; $env:SIM_SPEED='10'; pnpm stack
```
- `ENFORCE_OPENING_HOURS=false` lets you book passes and order food at any hour. Leave it out to see real park hours apply.
- `SIM_SPEED=10` runs the simulated park clock 10× faster, so wait times change visibly.
- Wait for 7 lines that end in `started`. Each service's log is in `.logs\<service>.log`.
- Check it's ready: open http://localhost:4000/readyz. It should show `"status":"ready"`.

**Terminal 2: guest app on the web (Expo)**
```powershell
pnpm --filter @parkpal/shell web
```
Opens http://localhost:8081. The first bundle takes 30–60 seconds.

**Terminal 3: web host with runtime micro frontends and the ops console**
```powershell
pnpm web:dev
```
This serves the host on http://localhost:3300, plus the micro frontends on ports 3101–3104.

**Terminal 4:** keep this free for the test commands in Part 6.

| What | URL |
|---|---|
| Guest app (Expo web) | http://localhost:8081 |
| Web host (Module Federation) | http://localhost:3300 |
| Ops console | http://localhost:3300/ops |
| Guest API docs (Swagger) | http://localhost:4000/docs |
| Redpanda Console (Kafka) | http://localhost:8080 |
| Grafana | http://localhost:3001 (`admin` / `GRAFANA_ADMIN_PASSWORD` from `.env`) |

### Demo accounts
All three use the password `DEMO_PASSWORD` from your `.env`.

| Email | Role | Where to use it |
|---|---|---|
| `guest@demo.park` | Guest (Priya), with a linked ticket and a family of 4 | Guest app |
| `staff@demo.park` | Ops staff | Ops console |
| `kitchen@demo.park` | Kitchen | Ops console, kitchen board |

---

## Part 3: The guest app on the web (http://localhost:8081)

Work through these in order. Each step says what you should see.

### 3.1 Sign up and onboarding
1. Open http://localhost:8081. The **welcome carousel** appears. Click **Next** twice, then **Create account**.
2. Enter a name, a new email (for example `me1@test.park`) and a password of 10 or more characters. Click **Create account**.
   - Try clicking **Create account** with an empty field first. It should say what's missing.
3. **Link ticket.** Your new account has no ticket, so add one from Terminal 4:
   ```powershell
   node --env-file=.env scripts/load-seed.mjs 5
   ```
   This creates tickets `LOAD-00001` to `LOAD-00005` for today. Enter **Ticket code** `LOAD-00001` and **Wristband ID** `LOADWB-00001`, then click **Link ticket**.
   - A wrong code should give a clear error. Linking the same ticket twice should be refused.
4. **Family.** Add a child, for example `Mira`, `98` cm. Click **Add member**, then **Finish**.
5. You land on **Explore**.

(To skip this, sign in as `guest@demo.park`, which already has a ticket and family.)

### 3.2 Explore: live waits on the custom map
- The **park map** is the custom SVG. Each ride marker shows its wait in minutes.
- Below it is the ride list with **wait badges** in green, amber or red.
- **Live updates:** watch for 30–60 seconds. Waits change without a refresh, because the simulator pushes them over Socket.IO.
- **Height filter:** with Mira (98 cm) in the family, tall rides show **"Too short: Mira"**.
- Click a ride. **Ride detail** shows the description, minimum height, a **wait-trend chart** and a **Book a pass** button.

### 3.3 Virtual return pass
1. From a ride, click **Book a pass**, or open **Passes → Book**.
2. Choose a time window. Each one shows "N left".
3. Choose a party size. Sizes above your ticket's party size are refused.
4. Click **Confirm pass**. A **QR entry code** appears with a countdown to your window.
5. **Rules to test:**
   - Book a second pass for the **same ride**. It should be refused ("already has a pass").
   - Book passes on several rides until you hit the **pass limit**. It should be refused with a clear message.
   - Cancel a pass from **Passes**. Its places return to that window.

### 3.4 Food pickup
1. Open **Dine**. Cafés show how busy they are and "ready in about N min".
2. Open **Dino Diner**, add items, then **Review order** → **Place order**.
3. The **order tracker** shows *Order received*.
4. Keep this page open and go to Part 5.3, where the kitchen moves the order on. The guest screen changes to **Preparing**, then **Ready for pickup**, with a window number, live and without a refresh.
5. Card payments only work if Stripe keys are set in `.env`. Otherwise orders are pay at the counter, and that's expected.

### 3.5 Notifications and profile
- **Notifications** (the bell) lists your messages, such as order-ready and ride-paused notices.
- **Profile** lets you edit family members and sign out.

### 3.6 Responsive layout
Make the browser narrow (under 768 px), or press F12 and turn on device mode. The **side rail** becomes **bottom tabs**, and screens reflow into one column.

---

## Part 4: The guest app on a phone (Expo Go)

1. The phone and the PC must be on the **same Wi-Fi**.
2. The first time, allow Node through **Windows Firewall** on private networks. Windows usually asks when the BFF or Expo starts. The phone needs to reach ports **8081** (the app bundle) and **4000** (the API).
3. Stop Terminal 2 if it's running, then start Expo for devices:
   ```powershell
   pnpm --filter @parkpal/shell start
   ```
4. A **QR code** appears in the terminal.
   - **Android:** open Expo Go and tap *Scan QR code*.
   - **iPhone:** scan with the Camera app and open the link in Expo Go.
5. The app loads on your phone and calls the API on your PC automatically, using the PC's address from the Expo connection.
6. If it can't reach the API:
   - Find your PC's IP with `ipconfig` (the IPv4 address, for example `192.168.1.20`).
   - Restart Expo with the address set:
     ```powershell
     $env:EXPO_PUBLIC_BFF_URL='http://192.168.1.20:4000'; pnpm --filter @parkpal/shell start
     ```
   - Still failing? Run `pnpm --filter @parkpal/shell start -- --tunnel`. This handles the app bundle only; the API still needs the firewall rule.
7. Repeat Part 3 on the phone. Mobile-only things to try:
   - **Scan a ticket QR** with the camera during onboarding. Allow camera access. Make a QR (any QR generator) containing the text `PARKPAL:LOAD-00002:LOADWB-00002`. Scanning it fills in both fields; any other QR says it isn't a park ticket.
   - **Notifications:** book a pass on a water ride such as *Tidal Wave*, then trigger rain (Part 6.2). A "Paused for rain, your pass stays valid" message appears in the app's notifications list. Remote push pop-ups need an iPhone or a development build: Expo Go on Android dropped remote push in SDK 53.
   - Bottom tabs, safe areas, the keyboard staying clear of fields, and VoiceOver or TalkBack reading the buttons.

**Emulators:** with Android Studio's emulator running, press `a` in the Expo terminal. It uses `10.0.2.2:4000` for the API automatically. On a Mac with Xcode, press `i` for the iOS simulator.

---

## Part 5: Web host and ops console (http://localhost:3300)

### 5.1 Guest screens through Module Federation
1. Open http://localhost:3300 and sign in as `guest@demo.park`.
2. Explore, Passes and Dine look like the Expo app. Here each section is a separate **remote** loaded at runtime.
3. Press F12 → **Network**. You'll see `remoteEntry`/manifest files load from ports 3101 (wait), 3102 (pass) and 3103 (dining).
4. **Isolation test:** stop the dining remote, or rename `mf-manifest.json` in `packages/mfe-dining/dist-web` if you serve the built files. Dine shows an error card, and the rest of the app keeps working.
5. The full no-rebuild swap demo is in `docs/evidence/gate6-mfe-swap.md`.

### 5.2 Ops console as staff
1. Open http://localhost:3300/ops and sign in as `staff@demo.park`.
2. **Overview:** KPIs (guests in park, average wait, rides open or paused, orders in progress), a **zone heatmap** on the park map, and live alerts.
3. **Rides:** pause a ride, for example *Sky Drop*, and pick a reason.
   - In another window, as a guest, the ride changes to **"Paused · Technical"** within a few seconds, and booking it is disabled.
   - Click **Reopen** and the guest view returns to normal.
   - The path behind this: Postgres change → Debezium → Kafka → BFF → Socket.IO.
4. **Slots:** raise or lower pass capacity for a window. The guest's "N left" changes.

### 5.3 Kitchen board
1. Sign out, then sign in at http://localhost:3300/ops as `kitchen@demo.park`.
2. **Kitchen** shows orders in columns: Received → Preparing → Ready → Collected.
3. **Drag** the order from 3.4 to **Preparing**, then to **Ready**. The guest's tracker updates live.

### 5.4 Role check
Sign in at `/ops` as `guest@demo.park`. You should be refused: guests can't reach ops.

---

## Part 6: Test the features under the hood

Run these in Terminal 4.

### 6.1 Caching
Sign in as a guest in the browser, then press F12 → Network and reload **Explore** twice within 15 seconds. The `explore/home` response header shows `X-Cache: MISS`, then `X-Cache: HIT`.

### 6.2 Simulator scenarios (rain, surge)
The simulator's admin calls need the internal token from `.env`:
```powershell
$t = (Select-String '^INTERNAL_TOKEN=' .env).Line.Split('=',2)[1]; Invoke-RestMethod -Method Post -Uri http://localhost:4105/scenarios/rain-storm -Headers @{ 'x-internal-token' = $t }
```
Rain-sensitive rides (the water rides and some outdoor ones) pause with reason *rain*. Guests see them paused, and guests holding a pass on one get a "Paused for rain" notification. The ops console shows the pauses.

Clear the rain:
```powershell
$t = (Select-String '^INTERNAL_TOKEN=' .env).Line.Split('=',2)[1]; Invoke-RestMethod -Method Post -Uri http://localhost:4105/scenarios/clear-skies -Headers @{ 'x-internal-token' = $t }
```
Surge one ride (factor 0–5; 1 returns it to normal). Its wait climbs over the next minute:
```powershell
$t = (Select-String '^INTERNAL_TOKEN=' .env).Line.Split('=',2)[1]; Invoke-RestMethod -Method Post -Uri http://localhost:4105/scenarios/surge -Headers @{ 'x-internal-token' = $t } -ContentType 'application/json' -Body '{"rideId":"thunder-loop","factor":3}'
```

### 6.3 Event streaming and CDC
- Open http://localhost:8080 (Redpanda Console) → **Topics**. Pause a ride in ops and a new message appears in the rides CDC topic.
- Automated end-to-end check:
  ```powershell
  pnpm e2e:cdc
  ```
  It should end with `8/8`.

### 6.4 Observability (needs Part 1.3)
1. Open http://localhost:3001 and sign in as `admin` with `GRAFANA_ADMIN_PASSWORD` from `.env`.
2. **Dashboards → ParkPal** has five dashboards: Park opening traffic, API golden signals, Kafka & CDC, Cache, and Business.
3. **Generate traffic** (k6 installed):
   ```powershell
   node --env-file=.env scripts/load-seed.mjs 600
   ```
   Stop Terminal 1 and restart it with the rate limits raised for the load test:
   ```powershell
   $env:ENFORCE_OPENING_HOURS='false'; $env:RATE_LIMIT_SCALE='1000'; pnpm stack
   ```
   ```powershell
   k6 run -e VUS=200 -e TICKET_OFFSET=300 infra/k6/opening-rush.js
   ```
   The dashboards fill with requests per second, p95 latency, cache hit ratio and bookings. Use a new `TICKET_OFFSET` for each run (for example 300, then 400), because each run claims its tickets.
4. **Alert:**
   - In Terminal 4, start the alert sink: `node scripts/alert-sink.mjs`.
   - Find ride-svc's process: `Get-NetTCPConnection -LocalPort 4101 -State Listen | Select OwningProcess`.
   - Stop it: `Stop-Process -Id <that id>`.
   - Within about 90 seconds Grafana's **Alerting** page shows *Service stopped reporting* firing, and the sink prints it.
   - Restart Terminal 1 afterwards.
5. **Trace to logs:** go to **Explore → Tempo**, search for recent traces and open one. Click **Logs for this span** to see the matching Loki logs.

### 6.5 Security and quality checks
```powershell
pnpm lint
```
```powershell
pnpm typecheck
```
```powershell
pnpm test
```
```powershell
pnpm --filter @parkpal/shell e2e
```
The last one runs the guest end-to-end flow and the accessibility check. It needs the stack (Terminal 1) running.

---

## Part 7: Stop and reset
- **Stop the app:** press Ctrl+C in Terminals 1–3.
- **Stop Docker services** (keeps your data):
  ```powershell
  pnpm infra:down
  ```
- **Reset the database** to the seeded park (this removes your test accounts, orders and load-test data):
  ```powershell
  pnpm db:reset
  ```
- **Remove load-test data only:**
  ```powershell
  node --env-file=.env scripts/load-seed.mjs --clean
  ```

## Troubleshooting
| Symptom | Fix |
|---|---|
| `readyz` shows redis or postgres failing | `pnpm infra:ps`; start Docker Desktop, then `pnpm infra:up` |
| "Booking/ordering closed" | Restart Terminal 1 with `ENFORCE_OPENING_HOURS=false` |
| No pass windows to book | `node --env-file=.env scripts/load-seed.mjs 5` creates windows starting in 5 minutes |
| Live updates don't arrive | Check Debezium: http://localhost:8083/connectors/parkpal-pg/status should say RUNNING; if not, `pnpm cdc:register` |
| Phone shows "Network request failed" | Same Wi-Fi, firewall allows port 4000, or set `EXPO_PUBLIC_BFF_URL` (Part 4.6) |
| Web host section shows an error card | Its remote isn't running; check Terminal 3 |
| Port already in use | Something from an earlier run is still running; stop it, or reboot Docker for 8080/8083/9090 |
