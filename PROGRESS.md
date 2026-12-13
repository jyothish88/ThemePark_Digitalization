# ParkPal Build Progress

Source of truth: `ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md` · Prompt: `AGENT_BUILD_PROMPT.md`

## Phase checklist
- [x] Phase 0 Foundation (CI-on-PR check pending a GitHub repo)
- [x] Phase 1 Data and custom world
- [x] Phase 2 Domain services
- [x] Phase 3 BFF
- [x] Phase 4 Streaming and CDC
- [ ] Phase 5 Front end
- [ ] Phase 6 Web runtime MFE + Ops
- [ ] Phase 7 Observability and load
- [ ] Phase 8 Hardening
- [~] Phase 9 Presentation assets (assets done; dry run and video pending)
- [ ] Phase 10 (optional) AI planner

---

## Phase 0: Foundation (2026-12-12)

### Done
- Monorepo: `pnpm-workspace.yaml`, `turbo.json`, root scripts (`setup`, `dev`, `lint`, `typecheck`, `test`, `infra:*`, `env:gen`).
- `packages/config`: strict TS base config. Root `eslint.config.mjs` (typescript-eslint, prettier, **MFE boundary rule**).
- `packages/contracts`: Zod schemas for rides, explore DTOs, family, slots, passes, orders, errors and roles; the order state machine; Kafka topics, CDC row schemas, realtime events, rooms and bus events.
- `services/shared`: `loadEnv` (exits on bad config), `AppError`/`toApiError`, pino logger with traceId, HTTP client (timeout + circuit breaker), Redis factory, Kafka factory + `processMessage` (dedupe, retry with backoff, DLQ), OTel bootstrap (`--import @parkpal/shared/otel`).
- `infra/docker-compose.yml`: profile `core` (postgres with logical WAL, mongo replica set, redis, redpanda, redpanda-console, Debezium connect) and profile `obs` (otel-collector, prometheus, loki, tempo, grafana with provisioned datasources). Healthchecks on core services.
- Scripts: `gen-env.mjs` (random dev secrets, never overwrites), `wait-for.mjs` (waits for healthy containers).
- CI: `.github/workflows/ci.yml` (lint, build, typecheck, test, compose config validation), `security.yml` (CodeQL, Semgrep, Gitleaks, Trivy, pnpm audit), `dependabot.yml`, `.coderabbit.yaml`.
- ADRs 001 (TypeScript 6 pin) and 002 (Mongo replica set host).

### Gate 0 results
| Check | Result | Command |
|---|---|---|
| Install | PASS | `pnpm install` |
| Lint | PASS (0 problems) | `pnpm lint` |
| Build | PASS (2/2) | `pnpm build` |
| Typecheck | PASS (2/2) | `pnpm typecheck` |
| Tests | PASS (contracts 5, shared 10) | `pnpm test` |
| MFE boundary rule fires | PASS | eslint on a throwaway `packages/mfe-zz` importing `@parkpal/mfe-pass` |
| `.env` generation | PASS | `pnpm env:gen` |
| Core infra healthy (rerun after Docker install) | PASS: postgres, mongo, redis, redpanda, connect healthy; console up (~600 MB total) | `pnpm infra:up && pnpm infra:wait` |
| Postgres logical WAL | PASS (`wal_level=logical`) | `psql -c "show wal_level"` |
| Mongo replica set | PASS (`rs0`) | `mongosh --eval rs.status().set` |
| Debezium Postgres connector available | PASS | `GET localhost:8083/connector-plugins` |
| Kafka from host (external listener) | PASS (`localhost:19092`) | kafkajs admin `describeCluster` |
| Observability stack (`obs` profile) | PASS: collector, Prometheus, Loki, Tempo, Grafana up; Grafana has 3 provisioned datasources | `pnpm infra:obs` |
| Telemetry end to end | PASS: test trace found in Tempo, metric in Prometheus (`gate0_check=42`), log in Loki | OTLP POST to `localhost:4318` |
| CI workflows run on first PR | **NOT RUN**: no GitHub remote yet | push + open PR |

### Deviations
- TypeScript pinned to 6.0.x ([ADR 001](docs/adr/001-typescript-6.md)).
- The ESLint config lives at the repo root rather than inside `packages/config` (one flat config covers the whole monorepo).

### Blockers
1. ~~Docker Desktop isn't installed / file sharing declined.~~ Resolved 2026-12-12.
1a. Docker Desktop has about 2 GB of memory. Core uses about 600 MB; raise it to 4 GB or more before adding the app services.
1b. kafkajs prints `TimeoutNegativeWarning` on Node 26 (a harmless timer warning in the library). Watch it in Phase 4; switch to `@confluentinc/kafka-javascript` (kafkajs-compatible API) if it causes real issues.
2. **No GitHub repository yet.** Needed for CI, CodeRabbit (install the CodeRabbit GitHub app on the repo) and the security workflows.

### Unverified
- Container image tags (`quay.io/debezium/connect:3.0`, `:latest` for Redpanda, Grafana stack and OTel) were chosen without pulling them. The first `pnpm setup` will confirm them.
- The pnpm build scripts for `protobufjs` were left unapproved (only a version-check postinstall); nothing currently depends on it running.

### Next
See Phase 1.

---

## Phase 1: Data and custom world (2026-12-12)

### Done
- `data/` → `@parkpal/park-data`: Zod schema with cross-reference checks (unique ids, zone references, every ride/café inside its zone polygon, every café has a menu, walkway edges valid), `park.config.json` (Wonder Valley Adventure Park: 6 zones, 24 rides, 9 cafés, 51 menu items, 4 shows, 8-node walkway graph), crowd model (`arrivalCurve`, `dayFactor`, `queueLength`, `estimateWaitMin`), park-time helpers (DST-safe local→UTC), placeholder map generator → `data/map/park-map.svg`.
- `packages/db` → `@parkpal/db`: Drizzle schema for all tables in guide C4 with check constraints and the partial unique index; generated SQL migration + custom CDC publication migration; Mongo models (time-series `footfall`, `wait_history`; `ride_status_history`, `menus`, `notifications`); `db:migrate`, `db:reset` (refuses in production), idempotent `seed`.
- Root scripts: `db:migrate`, `db:reset`, `seed`; `setup` now also migrates and seeds.

### Gate 1 results
| Check | Result | Command |
|---|---|---|
| Reset then seed twice, identical counts | PASS: zones 6, rides 24, cafés 9, pass_slots 288, users 53, tickets 51, family_members 147, menus 9, footfall 34,560, wait_history 34,560, ride_status_history 120 (both runs) | `pnpm --filter @parkpal/db db:reset`, then `seed` ×2 + diff |
| No duplicates after rerun | PASS (0 duplicate emails, 0 duplicate slots) | SQL count vs count distinct |
| Config validates; every ride/café inside its zone | PASS | `data.test.ts` |
| Schema rejects bad data (outside zone, duplicate id, unknown zone, café without menu) | PASS | `data.test.ts` |
| Map has an element for every zone/ride/café/show id, and matches the committed file | PASS | `data.test.ts` |
| Slots stored in UTC, 09:00–21:00 park time | PASS | SQL with `at time zone 'Asia/Kolkata'` |
| DB rejects overbooking (`booked > capacity`) | PASS | `pass_slots_booked` check violated |
| DB rejects a 2nd active pass on the same ride/day | PASS | `reservations_one_active_per_ride` violated |
| DB rejects impossible heights | PASS | `family_height_range` violated |
| CDC publication = rides, reservations, orders | PASS | `pg_publication_tables` + `migrations.test.ts` |
| Mongo time-series collections | PASS (`footfall`, `wait_history`) | `getCollectionInfos({type:'timeseries'})` |
| Lint / typecheck / tests | PASS (31 tests across 4 packages) | `pnpm lint && pnpm typecheck && pnpm test` |

### Deviations
- Drizzle instead of Prisma ([ADR 003](docs/adr/003-drizzle-instead-of-prisma.md)).
- Shared `@parkpal/db` package; data lives in the `@parkpal/park-data` workspace ([ADR 004](docs/adr/004-shared-db-package.md)).
- The placeholder map is written to `data/map/park-map.svg`; mfe-wait (Phase 5) will import it from there instead of keeping a copy in its own assets.
- 9 cafés instead of 7 (a dessert stand and a second plaza outlet); 51 menu items, inside the 40–60 range.
- TypeScript 6 no longer loads Node types by default, so the base tsconfig sets `"types": ["node"]`.

### Notes
- Demo login: `guest@demo.park`, `staff@demo.park`, `kitchen@demo.park`; the password is `DEMO_PASSWORD` in `.env`.
- The demo guest's family (Priya 163, Arjun 178, Aarav 112, Mira 98 cm) exercises all three height-filter states.
- Pass slots are seeded for today's park date only. Phase 2's scheduler will create the next day's slots.

### Next
See Phase 2.

---

## Phase 2: Domain services (2026-12-12)

### Done
- `services/shared`: `createService` (helmet, request ids, `/healthz`, `/readyz` with per-dependency checks, internal-token auth with constant-time compare, user context from BFF headers, JSON errors, malformed-JSON handling), `startService` (graceful shutdown), `validate`, `requireUser`, `runConsumer` (dedupe on topic/partition/offset marked only after success, retries, DLQ).
- `packages/contracts`: internal headers, Debezium envelope schemas (full before/after), `waits.updated` topic.
- `packages/db`: `push_tokens` table (migration 0002), shared `ensureSlots`, `seedWorld`, test-database helpers.
- **ride-svc** (4101): rides list/detail (live wait from Redis, today vs 30-day typical trend from Mongo), staff status change; consumers: `footfall.raw` → wait → Redis + Mongo + `waits.updated`; `pg.public.rides` → status history + wait invalidation.
- **pass-svc** (4102): slots with live remaining seats, my passes, book (Redis Lua reserve → per-ticket advisory lock → limits → insert → guarded slot update → compensation on failure), cancel, QR token, ops capacity/call-batch/slot summary; scheduler (call 10 min ahead, expire, ensure today and tomorrow's slots, Redis lock); consumer: ride pause → move affected passes to the next free window.
- **dining-svc** (4103): cafés with live load and ready estimate, cached menus, orders (server-side pricing, line merging, opening hours, pickup-time checks, idempotency key with replay), state machine with compare-and-set, pickup-window balancing, kitchen board, guest-only-own access.
- **notifier-svc** (4104): CDC consumers for rides/reservations/orders → park-time messages → idempotent store (deterministic ids) → `notifications.out` → Expo push (best effort); notification list, mark read, push-token registration (Expo tokens only).
- `gen-env` now appends missing keys to an existing `.env`.

### Gate 2 results
| Check | Result | Command |
|---|---|---|
| **200 parallel bookings on a 50-seat slot** | PASS: 50 × 201, 150 × 409 `SLOT_FULL`, Postgres `booked`=50, 50 reservation rows, Redis counter 0 | `pass.int.test.ts` |
| Pass limit holds under racing requests | PASS: 6 parallel bookings by one ticket → exactly 3 succeed | `pass.int.test.ts` |
| Rejected bookings don't leak seats; cancel restores them | PASS | `pass.int.test.ts` |
| State machine rejects illegal transitions | PASS: `PLACED→PICKED_UP` → 409, unknown status → 400, racing kitchen updates → one 200 + one 409 | `dining.int.test.ts` |
| Notifications are not duplicated on redelivery | PASS | `notifier.int.test.ts` |
| Lint / build / typecheck | PASS (8 packages) | `pnpm lint && pnpm build && pnpm typecheck` |
| Unit tests | PASS: 37 | `pnpm test` |
| Integration tests | PASS: 35 (ride 7, pass 10, dining 12, notifier 6) | `pnpm test:int` |
| Smoke: all 4 services start on the dev stack, `/readyz` ready, real data served, no-token calls rejected | PASS | started with `node dist/index.js`, probed with curl |
| Live Kafka: footfall event → ride-svc → wait 30 min (= ceil(350 / (700/60))) → `waits.updated` | PASS | `rpk topic produce footfall.raw` |

### Deviations
- Integration tests run on the Compose infrastructure with per-suite databases, not Testcontainers ([ADR 005](docs/adr/005-integration-tests-on-compose.md)).
- Stripe intent/webhook moves to the BFF in Phase 3 ([ADR 006](docs/adr/006-payments-in-bff.md)).
- Debezium envelopes are consumed whole rather than unwrapped (consumers need `before` to detect status changes). Phase 4's connector config must **not** use the `ExtractNewRecordState` SMT.
- `pnpm test:int` added; it needs `pnpm infra:up`.

### Notes
- Kafka topics were created by hand for the smoke test (`rpk topic create`, 3 partitions). Phase 4 adds the topic script.
- Debezium isn't registered yet, so status-change history and notifications fire only in tests. Phase 4 wires CDC end to end.
- `ENFORCE_OPENING_HOURS=false` lets you order outside café hours for evening demos.

### Next
See Phase 3.

---

## Phase 3: BFF (2026-12-12)

### Done
- `services/bff`: one codebase, two deployments: **Guest BFF** :4000 (`me`, `explore`, `passes`, `dining`) and **Ops BFF** :4001 (`--mode=ops`, `ops`). All 31 guest and 14 ops endpoints from guide C3 under `/api/v1`.
- Chain: request id + logs → helmet → CORS allow-list → JSON (raw body kept for Stripe) → JWT → signed-in check / staff RBAC → per-route rate limit, Turnstile, idempotency → validation → per-user GET cache → handler → `{code,message,traceId}` errors.
- Auth: argon2 passwords, 15-min HS256 access JWTs, opaque one-use refresh tokens in Redis (rotation via GETDEL, logout revokes), constant-time-ish login (dummy hash for unknown emails), guests refused by the ops console, staff signup disabled.
- Aggregators: `/explore/home` fans out to ride-svc, pass-svc, Postgres (family) and Open-Meteo (10-min Redis cache) in parallel; a failing non-critical source gives `degraded: true`, not a 500. `/ops/kpis` likewise.
- Explore extras: family-height `canRide/cannotRide`, filters and sorts, ride descriptions, the custom SVG map, walking routes (Dijkstra on the park's walkway graph).
- Caching: `/explore/home` 15 s per user with `X-Cache` and the `bff_cache_requests_total{cache,result}` metric (renamed `parkpal_cache_requests_total` in Phase 7); bookings, cancels and family edits drop the user's entry.
- Idempotency: `Idempotency-Key` on `POST /passes` and `POST /dining/orders` backed by `idempotency_keys` (same key + body → stored response with `Idempotent-Replay: true`; different body → 409; 5xx not stored); hourly purge of day-old keys.
- Payments ([ADR 006](docs/adr/006-payments-in-bff.md)): Stripe PaymentIntent (amount from dining-svc, Stripe idempotency key per order) and a signature-verified webhook recording the result via dining-svc. Off unless `STRIPE_SECRET_KEY` is set.
- Realtime: Socket.IO at `/rt` with the Redis adapter, JWT handshake, user room on connect, staff join `ops`, `subscribe` to `ride:{id}` or `order:{id}` (ownership checked). Kafka → sockets: `waits.updated`, `notifications.out`, ride and order CDC.
- OpenAPI 3 built from the shared Zod contracts (`/openapi.json`, Swagger UI at `/docs`); a test checks the documented and mounted routes match.
- `packages/api-client`: typed `createGuestClient` / `createOpsClient` (openapi-typescript + openapi-fetch), regenerated with `pnpm --filter @parkpal/api-client generate`.
- Also: migration 0003 (`users.notification_prefs`); notifier-svc skips the phone push for kinds a user turned off (inbox and socket still get it); dining-svc gained `/ops/stats` and payment record endpoints; services export their app factories for in-process BFF tests.

### Gate 3 results
| Check | Result | Where |
|---|---|---|
| Every protected endpoint: no token → 401 (all 41 routes, both BFFs), forged token → 401 | PASS | `bff.int.test.ts` "auth" |
| Happy path and validation failure per endpoint | PASS: 16 integration tests across auth, me, explore, passes, dining, ops, platform | `bff.int.test.ts` |
| **2nd `GET /explore/home` within 15 s is a cache hit** | PASS: `X-Cache: MISS` then `HIT`, identical body, `bff_cache_requests_total{cache=home,result=HIT}` ≥ 1; live: MISS → HIT | test + curl |
| **Same `Idempotency-Key` twice on `POST /passes`** | PASS: same 201 body, `Idempotent-Replay: true`, 1 reservation row; same key + different body → 409 | test |
| **`/docs` loads; API client compiles** | PASS: Swagger UI renders in a browser (25 guest paths); `@parkpal/api-client` builds and its test passes | browser + `pnpm build` |
| **6 rapid logins from one IP → 6th is 429** | PASS: `401 ×5, 429` | test |
| Degraded response when pass-svc is down | PASS: 200 with `degraded: true` | test |
| Stripe webhook rejects a bad signature, records a good one | PASS | test |
| Socket.IO: bad token refused; events reach the right sockets; order rooms need ownership | PASS | test |
| Live: footfall → ride-svc → `waits.updated` → BFF → socket client | PASS: `wait.updated {thunder-loop, 21 min}` | rpk + socket.io-client |
| Lint / build / typecheck | PASS (10 packages) | `pnpm lint && pnpm build && pnpm typecheck` |
| Unit tests | PASS: 42 | `pnpm test` |
| Integration tests | PASS: 52 (ride 7, pass 10, dining 12, notifier 7, bff 16) | `pnpm test:int` |

### Deviations
- Typed client uses openapi-typescript + openapi-fetch (types only, ~6 KB runtime) rather than a full code generator.
- Signed-in and staff checks run as router-level middleware before validation, so bad input from a signed-out caller is always 401, never 400. Unknown `/api/v1` paths answer 401 to signed-out callers.
- The login limit (5/min/IP) is shared by both BFFs (one Redis key) on purpose.
- Notification preferences control phone pushes only; the in-app inbox and live socket still receive every notification.
- Turnstile applies to `X-Client: web` requests; native apps rely on rate limits and per-ticket quotas (`shortcut:` noted in code).
- ETag/304 and cursor pagination from guide C3 are not added: every list is bounded (≤ 50 orders, 24 rides, 12 slots), and the map uses `Cache-Control`.

### Notes
- Run locally: start the four services, then `pnpm --filter @parkpal/bff dev` (guest :4000) and `pnpm --filter @parkpal/bff dev:ops` (ops :4001). Docs: http://localhost:4000/docs/ and http://localhost:4001/docs/.
- Ride and order CDC events reach sockets once Debezium is registered (Phase 4).

### Next
See Phase 4.

---

## Phase 4: Streaming and CDC end to end (2026-12-12)

### Done
- `infra/debezium/pg-connector.json` (pgoutput, publication `parkpal_cdc`, rides/reservations/orders, topic prefix `pg`, reservations keyed by `ticket_id`, plain JSON) and `pnpm cdc:register` (PUT, then waits for connector and task RUNNING; credentials from `.env`).
- `pnpm topics:create`: the 6 topics with 3 partitions each, plus a 1-partition `.dlq` twin for each. Idempotent.
- Both are now part of `pnpm setup`.
- `services/simulator` (:4105): the seed's crowd model (arrival curve × weekday factor × popularity, ±15 % noise), simulated clock at `SIM_SPEED` (starts at 11:00 when the park is closed), skips non-open rides, produces `footfall.raw` keyed by ride. Controls: `GET /status`, `PUT /speed`, `PUT /clock`, `POST /scenarios/rain-storm` (pauses the 15 rain-sensitive rides through ride-svc), `/scenarios/clear-skies`, `/scenarios/surge`.
- `pnpm e2e:cdc` (`scripts/e2e-cdc.mjs`): starts the 4 services and both BFFs, runs the Gate 4 flows on the real stack, cleans up after itself, exits non-zero on failure. Works at any hour (creates its own windows around now).
- kafkajs partitioner warning silenced.

### Gate 4 results (`pnpm e2e:cdc`: 8/8)
| Check | Result |
|---|---|
| Guest with a pass on Sky Drop; `UPDATE rides SET status='PAUSED'` → `ride.status` on the guest socket | PASS: 428 ms |
| → `pass.extended` on the guest socket ("your new window is 23:52–00:52") | PASS: 932 ms (Postgres → Debezium → pass-svc → Postgres → Debezium → notifier → Kafka → BFF → socket) |
| Pass moved to the next window | PASS |
| Mongo `ride_status_history` row written | PASS |
| Redis `wait:sky-drop` invalidated | PASS |
| Kitchen sets READY → `order.status=READY` on the guest socket | PASS: 826 ms, pickup window 1 |
| → "Your tray is ready… window 1, Dino Diner" notification | PASS: 836 ms |
| Notifier killed, its offsets rewound past the test's events, restarted → no duplicates | PASS: 3 notifications before and after, 0 re-sent |
| Simulator live (speed 30): 24/24 rides get live waits; rain-storm pauses 15 rides via CDC; clear-skies reopens them | PASS (manual) |
| Lint / build / typecheck; unit 47; integration 52 | PASS |

### Deviations
- **No unwrap SMT**: the full envelope is kept because every consumer reacts to a transition and needs `before` ([ADR 007](docs/adr/007-cdc-full-envelope.md)).
- `snapshot.mode=no_data`: no initial snapshot; history comes from the seed.
- The optional legacy turnstile adapter mock is not built; requirement #10 is PPT-only.

### Notes
- After `pnpm infra:down` with volumes removed, rerun `pnpm topics:create && pnpm cdc:register` (both are in `pnpm setup`).
- Demo controls: `curl -XPOST -H "x-internal-token: …" localhost:4105/scenarios/rain-storm`. Phase 7's ops console can call these.

### Next
Phase 5, first task: Expo app shell (router, auth screens, API client and socket wiring). Decide the app name and branding first.

## Phase 5: Front end, shell and MFEs 1-3 (2026-12-12)

### Done
- `apps/shell`: Expo SDK 58 + Expo Router app (web, iOS, Android). Welcome, sign-up/login, ticket link (QR scan on native, typed codes everywhere), family heights, tabs Explore / Passes / Dine / Profile (bottom bar on phones, left rail from 768 px), notifications, profile with push preferences.
- `packages/shell-sdk`: the only thing MFEs import from the shell (API client, socket, event bus, toasts, `useLiveEvent`). Lint stops MFEs importing each other.
- `packages/ui`: theme (light/dark), primitives, wait badges, skeletons, empty/error states, split view, bottom sheet, QR code.
- MFE 1 `mfe-wait`: park map (custom SVG + live markers as accessible buttons, pan/zoom, walking route), filters, ride detail with height check and wait trend.
- MFE 2 `mfe-pass`: 3-step booking with Idempotency-Key, pass QR with countdown, cancel.
- MFE 3 `mfe-dining`: cafes, menu + cart + pickup time, live order status over `order:{id}`, QR when READY, Stripe Elements on web.
- Each MFE is wrapped by `<Mfe>`: feature flag (`EXPO_PUBLIC_MFE_OFF`), error boundary, suspense.
- Fixes found while running it: the park map now uses inline SVG attributes (react-native-svg ignores `<style>`), drops ARIA/data attributes React web rejects; walking routes accept a zone as the start point.

### Gate 5 results
- Web, manual run in the browser: sign up → link ticket → add family → Explore (map + list, live waits, weather) → ride detail → walking route → booking flow.
- Web, Playwright (`pnpm --filter @parkpal/shell e2e`): sign up → family → book a pass (QR shown) → order food → kitchen moves it to READY via the Ops BFF → guest screen shows "Ready for pickup" live. 1/1 passed in 14.5 s.
- Native: `expo export --platform android --platform ios` bundles both (4 MB Hermes bytecode each). **Not run on a device or emulator yet** (no Android SDK/emulator on this machine; iOS simulator needs macOS).
- `pnpm lint`, `pnpm typecheck` (17 tasks), `pnpm test` (27 tasks) all pass.

### Deviations
- Native card payment deferred: Stripe's React Native SDK needs a dev build; native checkout shows "pay at pickup".
- Web keeps the refresh token in sessionStorage (native uses SecureStore). Upgrade to an httpOnly cookie before production.
- Turnstile widget not built yet (BFF skips the check when no secret is set).
- MFEs ship in one bundle; web module federation is Phase 6.
- Pass booking shows "No windows left today" late in the evening: slots are seeded for park hours. The Playwright test inserts its own current window.

### Next
Phase 6. Before that: run the app on a real phone with Expo Go (`pnpm --filter @parkpal/shell start`, same Wi-Fi) to tick native for Gate 5.

## Phase 6: Web runtime MFEs and ops console (2026-12-12)

### Done
- Module Federation 2 with Rsbuild. `packages/config/rsbuild-mfe.mjs` is the one config the host and every remote use:
  - shared singletons: react, react-dom, react-native-web, react-native-svg, react-query, `@parkpal/ui`, `@parkpal/shell-sdk`, `@parkpal/contracts`;
  - `react-native` → `react-native-web`, and `.web.tsx` files picked first.
- Remotes `mfe_wait` (3101), `mfe_pass` (3102), `mfe_dining` (3103) and `mfe_ops` (3104). Scripts: `pnpm web:build` and `pnpm web:dev`.
- `apps/web-host` (port 3300):
  - reads `/mfe-manifest.json` at start-up and registers the remotes at run time;
  - provides the same `ShellContext` as the Expo app, so the MFE code is unchanged;
  - has a small pushState router and an error boundary with Suspense around each remote;
  - the `/ops` area signs in separately against the Ops BFF.
- `shell-sdk`:
  - `createAuth` (moved out of the Expo app, so both hosts share the token refresh logic);
  - `OpsContext`/`useOps` for the ops console.
- `mfe-ops`:
  - KPI tiles;
  - zone heatmap drawn from the custom map's zone outlines (the Ops BFF heatmap now returns `polygon`);
  - alert feed;
  - rides table with a pause/reopen dialog that asks for a reason;
  - pass capacity editor per return window;
  - kitchen kanban: drag a ticket to the next column, or use its button (keyboard and screen readers);
  - role guard: kitchen staff see only the kitchen board. The BFF enforces roles anyway.
  - Live updates over the "ops" socket room.
- New Ops BFF route `GET /ops/cafes` (with the OpenAPI entry; the client was regenerated).
- `scripts/serve-static.mjs`: CORS static server for versioned remote folders.
- Fixes found along the way:
  - On paused or closed rides the "get a pass" button is now disabled with an explanation.
  - `Button` takes an `accessibilityLabel` (all ops buttons were announced as just "Pause").
  - `ResponsiveSplitView` keys its phone-layout children.
  - The Playwright test dates its ticket by the slot's park day, so it also passes just before midnight.

### Gate 6 results
- MFE swap without a host rebuild: **passed**. Steps and screenshots are in `docs/evidence/gate6-mfe-swap.md`.
  - Only `mfe-pass` was rebuilt and only the deployed `mfe-manifest.json` was edited.
  - A checksum of every other host file matched before and after.
- An ops user paused Sky Drop in the browser, and the guest page switched to "Paused · Technical" live (CDC → Socket.IO).
- A guest token gets 403 on `GET /ops/kpis`, `/ops/rides`, `/ops/alerts` and `/ops/cafes`, and on `PATCH /ops/rides/:id/status`. No token gets 401.
- `pnpm lint` clean, `pnpm typecheck` (19 tasks), `pnpm test` (28 tasks), `pnpm web:build` (5 tasks).
- Phase 5 Playwright test still passes after the auth move.

### Deviations
- Ports: the web host runs on 3300 because Loki and Tempo hold 3100 and 3200. `CORS_ORIGINS` now includes `http://localhost:3300`.
- The web host signs in only; sign-up and onboarding stay in the Expo app.
- The ops role in the web host is read from the JWT, only to choose what to show.
- The kanban drag uses PanResponder (it works with mouse and touch). There's no drop preview, only the snap-back animation.

### Notes
- Found earlier: when Redis is down, `POST /auth/login` hangs instead of failing fast (the rate limiter waits on Redis). Fix in Phase 8.
- `react-native-svg`'s web build imports native-only modules. They are stubbed (`packages/config/shims`), and missing exports are warnings.

### Next
Phase 7: observability and load (OTel in all services, Grafana dashboards and alerts, k6 opening-rush and lunch-peak).

## Phase 7: Observability and load (2026-12-13)

### Done
- OTel in all 7 services: traces, metrics and logs over OTLP, with `service.name`, `service.version` (git short SHA) and `deployment.environment`. The ESM loader hook is registered, so express, pino, ioredis and kafkajs are instrumented.
- Custom metrics: service heartbeat, dependency up (Postgres, Mongo, Redis), Debezium connector up, Kafka consumer lag, messages and DLQ, cache hits and misses, bookings, orders, orders by status, ride waits, rides by status, pass places left, open sockets.
- Five Grafana dashboards and seven alert rules, all generated from scripts and provisioned. The contact point is a webhook from `ALERT_WEBHOOK_URL`; by default `scripts/alert-sink.mjs` on the host prints deliveries.
- Grafana links Tempo traces to Loki logs and back via `trace_id`.
- k6: `infra/k6/opening-rush.js` and `lunch-peak.js`, with `scripts/load-seed.mjs` for load tickets and pass windows (`--clean` removes them).
- `pnpm stack` runs all built services with OTel; logs go to `.logs/`.
- `RATE_LIMIT_SCALE` relaxes rate limits for one-IP load tests. The BFF refuses to start with it in production (tested).
- The rate limiter fails fast when Redis is down (the login hang noted in Phase 6).

### Gate 7 results
- Service-down alert: **passed**. ride-svc stopped → Alerting at 76 s, webhook at 85 s. Details in `docs/evidence/gate7-observability.md`.
- Trace → logs: **passed** through the Tempo and Loki APIs. Not yet clicked through in the Grafana UI.
- k6: **passed**. opening-rush (200 users, 25,215 requests, 0 failed, home p95 10.6 ms) and lunch-peak (150 users, 20,787 requests, menu p95 5.6 ms, order p95 25 ms). Dashboard metrics: ~126 req/s, home cache 63–69% and menu 99.9% hits, lag 0, 608 bookings. Grafana screenshots still to take.
- `pnpm lint` clean, `pnpm typecheck` (19 tasks), `pnpm test` (28 tasks).

### Deviations
- Metrics are pushed through the collector, so "service down" means "no heartbeat for 45 s" instead of Prometheus `up`.
- Grafana's alert group interval is 10 s (it must be a multiple of the scheduler's 10 s).
- The BFF cache metric was renamed to `parkpal_cache_requests_total` so the menu cache shares it.

### Next
Grafana screenshots, then Phase 8.

## Phase 8: Security and quality hardening (2026-12-13)

### Done
- Semgrep (CI settings, locally): 19 findings → 0. Fixed invalid `ci.yml`, pinned all actions to SHAs, added a Dependabot cooldown and pnpm supply-chain settings.
- Project Semgrep rule `.semgrep/parkpal.yml` for Mongo filters built from request input, with tests; CI runs both.
- Planted NoSQL injection on `demo/planted-nosql-injection`: the registry packs missed it, the project rule caught it, then fixed and merged.
- ZAP API scan clean (120 checks). ZAP baseline: 3 medium CSP findings → 0, using a strict JSON-API policy, a hashed policy for `/docs`, Permissions-Policy and COEP.
- Accessibility: axe WCAG 2.1 AA clean on 12 guest screens, keyboard order on sign-in. Fixed roles, autocomplete, the disabled submit button, and labels that didn't match visible text.
- README: architecture, how to run, demo accounts, mocks, evidence for all 10 requirements.

### Gate 8 results
- Semgrep with `--error`: exit 0. `pnpm audit --audit-level high`: pass (8 moderate). ZAP: no medium or high findings.
- `security.yml` green on main: **not verifiable**, as there is no GitHub remote. CodeRabbit and CodeQL not run.
- README evidence table lists all 10 requirements. Items 9 and 10 point to Phase 9 deliverables.
- Details: `docs/evidence/gate8-security.md`.

### Deviations
- Local scans instead of a GitHub PR (no remote).
- `minimumReleaseAge` is 1 day rather than 7: 148 locked packages are newer than 7 days.
- Swagger UI's logo style stays blocked by the CSP (cosmetic), rather than allowing `unsafe-inline`.

### Next
Phase 9: presentation assets (diagrams, Helm charts with HPA/KEDA/PDB, demo script, dry run from a clean clone).

## Phase 9: Presentation assets (in progress)

### Done
- Diagrams in `docs/diagrams/` (Mermaid, rendered by GitHub): system architecture, MFE + BFF, CDC sequence, deployment and multi-region scaling, legacy turnstile integration (component + sequence).
- Helm chart `infra/k8s/helm/parkpal/`: one Deployment, Service and PodDisruptionBudget per service; HPA for ops tiers; KEDA ScaledObjects on Kafka lag for consumers; KEDA cron pre-scale at 08:30 opening and 12:30 lunch for the guest BFF, pass-svc and dining-svc. Evidence only, not deployed.
- `docs/DEMO_SCRIPT.md`: 5-minute run covering requirements 1–10, with stage commands and fallbacks; labels checked against the UI.
- Slide deck in Canva (13 slides): https://www.canva.com/d/rL0A-q2UAHzpMRk
- Mobile fixes found while testing: idempotency keys without Web Crypto (Hermes), sped-up simulator clock skips the closed night, "My passes" action at the pass limit.

### Not yet verified
- Helm chart not rendered (`helm template`): Helm isn't installed here.
- Mermaid diagrams not render-checked; check them on GitHub after pushing.

### Pending for Gate 9
- Dry run from a clean clone (`git clone` → `pnpm setup` → stack → demo script), twice, timed.
- Record the fallback video.
