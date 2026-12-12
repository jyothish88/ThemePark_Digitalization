# ParkPal: Architecture & Implementation Guide (v1.0, consolidated)

> Single source of truth for the Theme Park Live Ride Queue, Virtual Pass & Food Pickup app (Hackathon Brief #05).
> This guide supersedes and consolidates `PROJECT_STRATEGY_DRAFT.md` and `UI_STRUCTURE_DRAFT.md`. Those stay as background.
> Companion file: `AGENT_BUILD_PROMPT.md` (the prompt used to build it with agents).

---

## Part A: Context

### A1. Problem
Families at theme parks lose hours in hot queues and lunch lines, miss parades, and walk to rides their children are too short for, or that have closed for rain.

### A2. Product
A cross-platform (Web, iOS, Android) park companion, **ParkPal** (placeholder name), plus a web **Ops Console** for staff.

| # | Capability | User value |
|---|---|---|
| 1 | Live wait times on a custom park map | Pick the shortest queue nearby |
| 2 | Virtual Pass (free return-time slots) | Stop standing in lines |
| 3 | Family height filter | Only see rides everyone can ride |
| 4 | Rain / pause alerts with auto-extended passes | No wasted walks |
| 5 | Skip-the-line food ordering with a "tray ready" push | No lunch queue |
| 6 | Ops Console: crowd heatmap, ride control, kitchen board, slot capacity | Staff run the park; drives the live demo |
| 7 | (Optional) AI "Plan my day" agent | Hackathon "Agentic AI" differentiator |

### A3. Scoring (100 pts, 10 each)
1 Cross-platform FE · 2 MFE + BFF · 3 BFF API protocol · 4 Caching · 5 Polyglot persistence · 6 Event streaming + CDC · 7 Code review + security scans · 8 Observability + alerting · 9 Deployment & scaling (PPT only) · 10 Legacy integration (PPT only).

### A4. Project-wide rules (non-negotiable)
1. **Custom datasets only.** All park data is our own: a hand-authored static world plus a seeded synthetic generator. No real park data.
2. **Custom park map.** A hand-drawn SVG; no Google/Apple Maps tiles.
3. **One codebase** for Web, iOS and Android (Expo).
4. **Every scored requirement must leave visible evidence** (a screen, a dashboard, a PR, a diagram).
5. **The demo must run with one command** (`docker compose up` + `pnpm dev`).

---

## Part B: Technology Stack (final)

| Layer | Choice | Reason / note |
|---|---|---|
| Language | **TypeScript** everywhere (strict) | One language across front end and back end; shared types |
| Monorepo | **pnpm workspaces + Turborepo** | Independent MFE/service packages, affected-only builds |
| Front end | **Expo SDK (latest stable) + Expo Router + react-native-web** | Single codebase → Web/iOS/Android |
| UI | Own design system in `packages/ui` (+ NativeWind or Tamagui) | Responsive, light/dark |
| Map | `react-native-svg` + `react-native-gesture-handler` + `react-native-reanimated` | Same custom SVG map on every platform |
| Client data | TanStack Query (server cache) + Zustand (local state) | Caching on the client |
| Web MFE runtime | **Module Federation** (Rspack/Re.Pack web host or Vite federation host) | Runtime-independent MFEs on web |
| Native MFE | Build-time workspace packages + **EAS Update** channels | App-store compliant |
| BFF | **Node.js LTS + Express + TypeScript**, Zod, OpenAPI (zod-to-openapi), Swagger UI | REST, typed, documented |
| Realtime | **Socket.IO** + `@socket.io/redis-adapter` | Live waits/alerts, horizontally scalable |
| Domain services | Express + TS: `ride-svc`, `pass-svc`, `dining-svc`, `notifier-svc` | Domain ownership |
| Relational DB | **PostgreSQL 16** + Prisma (or Drizzle) | ACID: tickets, passes, orders |
| NoSQL DB | **MongoDB 7** + Mongoose (time-series collections) | Footfall, status history, menus |
| Cache | **Redis 7** | Waits, slot counters, rate limit, Socket.IO adapter, response cache |
| Streaming | **Redpanda** locally (Kafka API) / Kafka (MSK/Confluent) in prod · `kafkajs` | No ZooKeeper; same client code |
| CDC | **Debezium Postgres connector** (Kafka Connect) | Real WAL-based CDC |
| Push | Expo Notifications (FCM/APNs) + Web Push + in-app Socket.IO | "Window open", "tray ready" |
| Payments | Stripe (test mode) | Food checkout |
| Weather | Open-Meteo (free, no key) | Auto rain pause |
| Bot protection | Cloudflare Turnstile + Redis rate limit + per-ticket quotas | Ticket-bot defence |
| Auth | JWT access (15 m) + refresh (7 d, rotating), argon2 | Guest + staff RBAC |
| AI (optional) | Claude API with tool use (`getWaits`, `reservePass`, `placeOrder`) | Day planner agent |
| Code review | **CodeRabbit** (`.coderabbit.yaml`) | AI PR review |
| Security scans | CodeQL, Semgrep, Gitleaks, Trivy, `pnpm audit`, Dependabot, OWASP ZAP baseline | SAST/SCA/secrets/container/DAST |
| Observability | **OpenTelemetry** → Collector → Prometheus · Loki · Tempo → **Grafana** + Alerting | Logs, metrics, traces, alerts |
| Logging | pino + pino-http (JSON, with traceId) | Correlated logs |
| Testing | Vitest (unit), Supertest (API), Testcontainers (integration), Playwright (web e2e), k6 (load) | Proof that it works |
| Local infra | Docker Compose | One command |
| Prod (PPT) | Kubernetes (EKS/GKE), Helm, ArgoCD, KEDA, Cloudflare CDN | Requirement #9 |

**Fallbacks if the laptop is short on RAM:** OpenObserve instead of the Grafana stack; managed free tiers (Neon PG, MongoDB Atlas, Upstash Redis, Redpanda Serverless, Grafana Cloud).

---

## Part C: Architecture

### C1. System view
```
 ╔═════════════════════════ FRONT-END LAYER (one Expo codebase) ═════════════════════════════╗
 ║  iOS app      Android app      Web / PWA            Ops Console (web, staff)                ║
 ║  ┌──────────────────── SHELL / HOST ─────────────────────────────────────────────────┐    ║
 ║  │ Expo Router · auth · tabs · design system · push · event bus · MFE loader · flags   │    ║
 ║  └───────┬──────────────────────┬───────────────────────┬──────────────────┬──────────┘    ║
 ║     MFE 1 Park Map & Wait   MFE 2 Virtual Pass     MFE 3 Park Dining    MFE 4 Ops (web)      ║
 ╚══════════│══════════════════════│═══════════════════════│══════════════════│═══════════════╝
            │            REST /api/v1  +  WebSocket /rt     │                  │
 ╔══════════▼══════════════════════▼═══════════════════════▼══════════════════▼═══════════════╗
 ║ EDGE: Gateway/Ingress · TLS · WAF · Turnstile · Redis rate limit                            ║
 ║ BFF: Guest BFF (/explore /passes /dining /me + Socket.IO)      Ops BFF (/ops, RBAC)         ║
 ╚══════┬────────────────────┬────────────────────────┬──────────────────────┬────────────────╝
     ride-svc             pass-svc                dining-svc             notifier-svc
     │  │                   │  │                    │  │                      ▲
  Mongo Redis           Postgres Redis          Postgres Mongo                │
     │                      │                       │                         │
     └──────── footfall.raw ┴── Debezium CDC (WAL) ─┴──► Kafka/Redpanda ──────┘
               topics: pg.public.rides · pg.public.reservations · pg.public.orders
                       footfall.raw · notifications.out
 simulator ──► footfall.raw          turnstile-adapter ──► legacy Java turnstile (PPT)
 All ──OTel──► Collector ──► Prometheus · Loki · Tempo ──► Grafana (dashboards + alerts → Discord/Slack)
```

### C2. MFE layer (Requirement #2)
| MFE | Package | Screens | BFF routes | Service |
|---|---|---|---|---|
| Shell | `apps/shell` | Onboarding, auth, link ticket, family, profile, notifications | `/auth`, `/me`, `/tickets` | bff |
| 1 Park Map & Wait | `packages/mfe-wait` | Map, list, ride detail, filter | `/explore/*`, WS `ride:*` | ride-svc |
| 2 Virtual Pass | `packages/mfe-pass` | My passes, booking stepper, QR | `/passes/*`, WS `user:*` | pass-svc |
| 3 Park Dining | `packages/mfe-dining` | Cafés, menu, cart, checkout, tracking | `/dining/*`, WS `order:*` | dining-svc |
| 4 Ops Console | `packages/mfe-ops` | KPIs, heatmap, rides, kitchen, slots | Ops BFF `/ops/*` | all |

**Composition:** Web uses runtime Module Federation (each MFE has its own `remoteEntry.js` at a versioned CDN path). Native uses build-time workspace packages and ships JS-only updates via EAS Update.

**Rules:**
1. MFEs never import each other; navigation uses deep links (`parkpal://passes/book?ride=…`).
2. Shared state only via `ShellContext` (`user`, `family`, `ticket`, `navigate`, `notify`).
3. Cross-MFE signals use the typed event bus (`pass:booked`, `order:ready`, `ride:paused`).
4. Shared singletons: react, react-native, `@parkpal/ui`, `@parkpal/contracts`.
5. Every MFE is mounted inside `ErrorBoundary` + `Suspense`, so a failure in one never crashes the shell.
6. Each MFE has a feature flag.

### C3. BFF layer (Requirements #2 and #3)
- **Guest BFF** serves the shell + MFE 1–3. **Ops BFF** serves MFE 4. They share one codebase and are deployed as two units (`BFF_MODE=guest|ops`).
- One module per MFE: `modules/{explore,passes,dining,me,ops}` → `routes · controller · aggregator · dto`.
- **Aggregation** example: `GET /explore/home` fetches rides + waits, the user's passes, family heights and the weather in parallel, and returns one DTO per ride: `{id,name,zone,x,y,waitMin,status,canRide[],hasPass}`.
- Conventions: `/api/v1` · error `{code,message,traceId}` · cursor pagination · `Idempotency-Key` on POST · ETag/304 · `X-Client` header for payload trimming · OpenAPI at `/docs`.
- Resilience: per-call timeout of 800 ms, a circuit breaker (opossum), partial responses with a `degraded: true` flag.

**Guest BFF endpoints**
| Area | Endpoints |
|---|---|
| Auth/Me | `POST /auth/signup` · `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` · `POST /tickets/link` · `GET/PUT /me` · `GET/POST/PUT/DELETE /me/family` · `PUT /me/notifications` · `POST /me/push-token` |
| Explore | `GET /explore/home` · `GET /explore/rides?fitsFamily&zone&category&sort` · `GET /explore/rides/:id` · `GET /explore/map` · `GET /explore/route?from&to` |
| Passes | `GET /passes` · `GET /passes/slots?rideId&date` · `POST /passes` · `DELETE /passes/:id` · `GET /passes/:id/qr` |
| Dining | `GET /dining/cafes?zone` · `GET /dining/cafes/:id/menu` · `POST /dining/orders` · `GET /dining/orders` · `GET /dining/orders/:id` · `POST /dining/payments/intent` · `POST /dining/payments/webhook` |
| Realtime | WS `/rt`, rooms `ride:{id}`, `user:{id}`, `order:{id}`, `ops`; events `wait.updated`, `ride.status`, `pass.window.open`, `pass.extended`, `order.status` |
| Ops BFF | `GET /ops/kpis` · `GET /ops/heatmap` · `GET /ops/rides` · `PATCH /ops/rides/:id/status` · `GET/PUT /ops/slots` · `POST /ops/passes/call-batch` · `GET /ops/orders?cafe` · `PATCH /ops/orders/:id/status` · `GET /ops/alerts` |

### C4. Data architecture (Requirement #5)

**PostgreSQL (system of record, transactional)**
```
users(id uuid pk, email unique, password_hash, role enum[guest,staff,kitchen,admin], created_at)
tickets(id, user_id fk, code unique, wristband_id unique, park_date, party_size, status)
family_members(id, user_id fk, name, height_cm int check 50..230)
zones(id text pk, name, color)
rides(id text pk, zone_id fk, name, category, min_height_cm, throughput_per_hr, duration_min,
      thrill_level, rain_sensitive bool, x int, y int, status enum[OPEN,PAUSED,CLOSED], status_reason, updated_at)
pass_slots(id, ride_id fk, window_start, window_end, capacity, booked, unique(ride_id, window_start))
reservations(id, ticket_id fk, slot_id fk, party_size, status enum[BOOKED,CALLED,USED,EXPIRED,CANCELLED],
      qr_token, created_at, unique(ticket_id, ride_id, park_date) WHERE status in (BOOKED,CALLED))
cafes(id text pk, zone_id, name, x, y, prep_capacity_per_15min, opens, closes)
orders(id, user_id, cafe_id, status enum[PLACED,PREPARING,READY,PICKED_UP,CANCELLED], pickup_at, total_cents,
      idempotency_key unique, pickup_window int, qr_token, created_at, updated_at)
order_items(id, order_id fk, menu_item_id, name, qty, unit_cents)
payments(id, order_id fk, provider, provider_ref, status, amount_cents)
idempotency_keys(key pk, user_id, response jsonb, created_at)
```
`wal_level=logical` is set and the tables `rides`, `reservations` and `orders` are in the Debezium publication.

**MongoDB (high write, flexible, time-series)**
- `footfall` (time-series, timeField `ts`, metaField `rideId`): `{rideId, ts, queueCount, entries}`
- `wait_history` (time-series): `{rideId, ts, waitMin}`
- `ride_status_history`: `{rideId, from, to, reason, actor, ts}`
- `menus`: `{cafeId, categories:[{name, items:[{id,name,priceCents,prepMin,veg,allergens[],image}]}]}`
- `notifications`: `{userId, type, payload, sentAt, channel}`

**Redis keys**
| Key | Type | TTL | Use |
|---|---|---|---|
| `wait:{rideId}` | hash `{min,status,ts}` | 60 s | Live wait |
| `waits:all` | hash | 30 s | Explore list |
| `slot:{slotId}:left` | int | end of day | Atomic `DECRBY` via Lua: no overbooking |
| `cache:bff:{route}:{userId}:{hash}` | string | 15 s | BFF response cache |
| `menu:{cafeId}` | string | 10 min | Menu cache |
| `rl:{scope}:{id}` | counter | window | Rate limit |
| `sess:refresh:{jti}` | string | 7 d | Refresh token rotation/revocation |

Caching patterns: cache-aside + TTL; **event-driven invalidation** (a CDC event deletes the affected keys); ETag on the client; TanStack Query `staleTime`.

### C5. Event streaming & CDC (Requirement #6)
| Topic | Producer | Consumers | Key |
|---|---|---|---|
| `pg.public.rides` | Debezium | ride-svc (history → Mongo, cache bust), notifier (pause alerts), pass-svc (extend windows), bff realtime | ride_id |
| `pg.public.reservations` | Debezium | notifier (window open/extended), bff realtime | ticket_id |
| `pg.public.orders` | Debezium | notifier (order ready), bff realtime, ops KPIs | order_id |
| `footfall.raw` | simulator / turnstile-adapter | ride-svc (wait calc) | ride_id |
| `notifications.out` | notifier | push sender (Expo), bff realtime | user_id |
| `*.dlq` | consumers on failure | ops alert | — |

Consumer rules: idempotent handlers (dedupe on `source.lsn` + table key), manual commit after success, 3 retries with backoff, then DLQ. Debezium uses `ExtractNewRecordState` (unwrap) so consumers get flat rows.

**Flows**
1. *Rain pause:* staff or the weather job sets `rides.status=PAUSED` → CDC → pass-svc extends affected reservations (which itself produces CDC) → notifier pushes "Sky Drop paused, your pass moved to 14:30" → BFF emits to `ride:{id}` and `user:{id}`.
2. *Pass window:* a scheduler (every minute) sets `BOOKED→CALLED` 10 min before the window → CDC → push.
3. *Tray ready:* the kitchen board sets `READY` → CDC → push + WebSocket with the pickup window.
4. *Live waits:* simulator → `footfall.raw` → ride-svc computes `wait = ceil(queueCount / (throughput_per_hr/60))` → Redis + Mongo → `wait.updated`.

### C6. Security (feeds Requirement #7)
- Helmet, strict CORS allow-list, HTTPS only, JWT with short expiry and refresh rotation, argon2 hashes.
- Zod validation on every input; Prisma parameterised queries; Mongo with `sanitizeFilter`.
- Rate limits: login 5/min/IP, booking 10/min/ticket, global 300/min/IP; Turnstile on booking/orders (web).
- Business limits: max 3 active passes per ticket; one per ride per day; party ≤ ticket party size.
- Idempotency keys on POSTs; signed QR tokens (HMAC, expiring); Stripe webhook signature check.
- Secrets only in `.env` (git-ignored); `.env.example` committed; Gitleaks in CI.
- RBAC middleware on all `/ops/*`.

### C7. Observability (Requirement #8)
- **OTel SDK** (auto-instrumentation for http, express, pg, mongodb, ioredis, kafkajs) in every service, with `service.name` set.
- **Metrics:** RED per route, `cache_hits_total/misses`, `slots_remaining`, `kafka_consumer_lag`, `ws_connections`, `orders_by_status`, `bookings_total`, business KPIs.
- **Logs:** pino JSON with `traceId`/`spanId` → Loki.
- **Traces:** Tempo; Grafana links logs ↔ traces.
- **Dashboards (provisioned as JSON):** (1) Park opening traffic, (2) API golden signals, (3) Kafka & CDC, (4) Cache, (5) Business (bookings, orders, waits).
- **Alerts:** p95 latency > 500 ms 5 m · 5xx rate > 2% · consumer lag > 1000 · Debezium connector down · slot sell-out · Redis down → Discord/Slack webhook.
- `/healthz` (liveness) and `/readyz` (dependency checks) on every service.

### C8. CI/CD & code quality (Requirement #7)
- `.github/workflows/ci.yml`: install → lint (ESLint + Prettier) → typecheck → unit tests → integration tests (Testcontainers) → build → Docker build.
- `.github/workflows/security.yml`: CodeQL (js/ts), Semgrep (`p/owasp-top-ten`, `p/nodejs`, `p/react`), Gitleaks, Trivy (fs + images + IaC), `pnpm audit --audit-level high`, ZAP baseline against compose on `main`.
- `.coderabbit.yaml`: review profile "assertive", path instructions per folder (security focus for `services/**`), auto-review on PRs.
- Dependabot weekly; branch protection requires all checks green.
- Evidence: one PR with a deliberately planted vulnerability (e.g. an unvalidated query), caught by CodeRabbit + Semgrep, then fixed.

### C9. Deployment & scaling (Requirement #9, PPT)
- **Kubernetes** per region; Helm charts; **ArgoCD** GitOps; images signed (cosign).
- **Web:** static export + MFE remotes on CDN. **Native:** EAS Build + EAS Update channels (staging/prod).
- **Autoscaling:** HPA on CPU/RPS for BFF; **KEDA** on Kafka lag for consumers; a **scheduled pre-scale** (KEDA cron) 30 min before park opening (8:30) and at lunch; cluster autoscaler / Karpenter for nodes.
- **Max load:** queue-based load levelling for booking bursts (accept → 202 → process), Redis atomic counters, read replicas, CDN-cached static map, WebSocket fan-out via the Redis adapter, graceful degradation (serve cached waits when ride-svc is slow), and load shedding via 429 with `Retry-After`.
- **Multi-region HA:** active-active stateless tiers behind GeoDNS/anycast; Postgres primary with cross-region replicas (promotable, RPO < 1 min); Mongo replica set across 3 zones; Redis with replicas per region; Kafka with MirrorMaker 2; each park pinned to a home region for writes.
- Targets for the slide: 50k concurrent guests per park, 2k booking req/s at opening, p95 < 300 ms, 99.95% availability. Back them with k6 results.

### C10. Legacy integration (Requirement #10, PPT)
- On-prem **Java turnstile server** (SOAP/old REST, no autoscaling).
- **turnstile-adapter** (anti-corruption layer) in the cloud connects over **site-to-site VPN + mTLS**, translating legacy XML/DTOs to our contracts.
- **Validation path:** wristband tap → legacy turnstile → our adapter validates the ticket (Redis-cached list of valid tickets/wristbands, refreshed via CDC) → allow/deny.
- **Protection of the legacy system:** rate-limited, bulkhead, circuit breaker, timeouts, retry with jitter, request coalescing; never fan out guest traffic directly to it.
- **Sync:** entry events from legacy → adapter → `footfall.raw` / `entries` topic (outbox or log polling).
- **Offline mode:** if the link drops, gates validate against a locally synced allow-list and reconcile later.
- **Modernisation:** strangler-fig path; AI features stay in the cloud and read events, never touching legacy code.

---

## Part D: Custom Data & Map

### D1. Static world (`data/park.config.json`, validated by `data/schema.ts` with Zod)
- 6 zones: Adventure Ridge, Fantasy Kingdom, Kids Cove, Splash Lagoon, Food Plaza, Main Gate.
- 24 rides: mixed thrill levels; min heights 0/90/100/110/120/130/140 cm; 6 `rain_sensitive`; throughput 300–2000/hr; x/y on a 1000×1000 grid.
- 7 cafés with 40–60 menu items (prices in cents, prep minutes, veg/allergens).
- 4 shows/parades with route polylines; a walkway graph (nodes + edges with metres).

### D2. Synthetic generator (`services/simulator`)
- Faker with a fixed seed (`SEED=42`) for reproducibility.
- Arrival curve: `base(t) × popularity × dayFactor × noise(±10%)`. Opening peak 9–11, lunch dip 12–13:30, afternoon peak 14–17, decline after 19.
- Speed knob `SIM_SPEED` (e.g. 60 = 1 park hour per real minute).
- Scenarios (HTTP `POST /scenario/{name}`): `opening-rush`, `rain-storm`, `lunch-peak`, `ride-breakdown`, `calm`.
- Seeds 50 demo families (heights spread 90–180 cm), 30 days of history in Mongo, and demo accounts (`guest@demo.park`, `staff@demo.park`, `kitchen@demo.park`) whose passwords come from `.env`.

### D3. Map pipeline
Figma → export an SVG where each layer id equals its data id → SVGO (`--disable=cleanupIds`) → `packages/mfe-wait/assets/park-map.svg` → the `ParkMap` component renders the base layer + data overlays (wait colour, paused icon, height dimming, you-are-here, route). Walking routes use Dijkstra on the walkway graph. Until the Figma art exists, a generated placeholder SVG built from the zone polygons is used, so work is never blocked.

---

## Part E: UI Summary
Tabs: **Explore · Passes · Dine · Profile** (bottom tabs on phone; side nav at ≥ 768 px; two columns at ≥ 1024 px).
Wait colours: green < 15 min, amber 15–45 min, red > 45 min, grey paused.
Screens per MFE are as in `UI_STRUCTURE_DRAFT.md`. Accessibility: 44 px touch targets, screen-reader labels, dynamic type, contrast ≥ 4.5:1, never colour as the only signal (always a number and a label too).

---

## Part F: Repository Layout
```
parkpal/
├─ apps/
│  ├─ shell/                 # Expo app (iOS/Android/Web host)
│  └─ web-host/              # Module Federation host for web runtime MFEs
├─ packages/
│  ├─ mfe-wait/ mfe-pass/ mfe-dining/ mfe-ops/
│  ├─ ui/                    # design system
│  ├─ contracts/             # Zod schemas + TS types + event names (shared FE/BE)
│  ├─ api-client/            # generated from OpenAPI
│  └─ config/                # eslint, tsconfig, prettier presets
├─ services/
│  ├─ bff/ ride-svc/ pass-svc/ dining-svc/ notifier-svc/ simulator/ turnstile-adapter-mock/
│  └─ shared/                # logger, otel, kafka, redis, errors helpers
├─ data/                     # park.config.json, schema.ts
├─ infra/
│  ├─ docker-compose.yml     # pg, mongo, redis, redpanda, console, connect+debezium, otel, prometheus, loki, tempo, grafana
│  ├─ debezium/              # connector json
│  ├─ grafana/               # provisioning: datasources, dashboards, alerts
│  ├─ k8s/helm/              # charts (PPT evidence)
│  └─ k6/                    # load scripts
├─ docs/                     # ADRs, diagrams, PPT assets, demo script
├─ .github/workflows/        # ci.yml, security.yml
├─ .coderabbit.yaml  .env.example  turbo.json  pnpm-workspace.yaml
```

---

## Part G: Implementation Guide (phase by phase)

Each phase ends with a **gate**. Don't move on until the gate passes.

| Phase | Build | Gate (must pass) |
|---|---|---|
| 0 Foundation | Monorepo, tsconfig/eslint presets, `contracts`, Compose with all infra, `.env.example`, CI + security workflows, CodeRabbit | `docker compose up -d` → all containers healthy; `pnpm lint typecheck test` green; CI green on the first PR |
| 1 Data | `park.config.json` + Zod schema, Prisma schema + migrations, Mongo models + time-series, seed script | `pnpm db:reset && pnpm seed` succeeds twice in a row (idempotent); row counts match the config |
| 2 Services | ride/pass/dining svc REST + Redis logic; slot booking with a Lua script; unit + integration tests | Concurrency test: 200 parallel bookings on a 50-capacity slot → exactly 50 succeed |
| 3 BFF | Guest + Ops BFF modules, auth, aggregation, cache, OpenAPI/Swagger, rate limits, idempotency | Swagger at `/docs`; Supertest suite green; cache hit visible in metrics |
| 4 Streaming | Redpanda topics, Debezium connector registration script, consumers, notifier, Socket.IO gateway, simulator | Updating `rides.status` in psql → a WS client receives `ride.status` in < 2 s |
| 5 Front end | Shell + MFE 1–3, design system, map, push registration, responsive layouts | Runs on web, Android emulator and iOS simulator/Expo Go; Playwright smoke test green |
| 6 MFE runtime + Ops | Web federation host loading remotes; MFE 4 ops console | Deploying a changed `mfe-pass` remote alone updates the web without rebuilding the shell |
| 7 Observability | OTel in all services, Grafana provisioning, alerts, k6 opening-rush script | k6 run shows on the dashboard; the alert fires when ride-svc is stopped |
| 8 Hardening | ZAP baseline, planted-vuln PR demo, error states, empty states, accessibility pass | Security workflow green; no high findings |
| 9 PPT + demo | Diagrams for #9 and #10, demo script, recorded fallback video | Dry run of the 5-min demo twice without intervention |
| 10 Optional | AI day planner (Claude tool use) | Agent books a pass and an order end to end |

### Demo script (5 min)
1. Log in on a phone (Android) and on the web side by side.
2. Add children's heights → the Explore map dims rides that are too tall for them.
3. Book a virtual pass → the slot counter drops live on the other device.
4. Order lunch (Stripe test card).
5. Ops console: trigger the `rain-storm` scenario → the phone gets a "ride paused, pass extended" push.
6. Kitchen board: drag the order to Ready → push "Tray ready at window 3".
7. Grafana: run the k6 opening rush → latency/cache/lag panels move; stop ride-svc → the alert fires in Discord.
8. GitHub: show a PR with CodeRabbit comments plus Semgrep/CodeQL findings.
9. Slides: scaling (#9) and legacy turnstile (#10).

---

## Part H: Risks & Known Pitfalls
| Pitfall | Prevention |
|---|---|
| Expo web + Module Federation friction (Metro has no MF) | The federation host is a separate Rspack/Vite web app consuming MFE packages; Expo stays the native and fallback web build |
| Debezium sees nothing | `wal_level=logical`, a replication-role user, a publication created, the connector registered after migrations |
| Kafka consumer duplicates | Idempotent handlers + dedupe key |
| Overbooking under load | Redis Lua decrement + PG unique constraint + transaction; compensate (re-increment) on DB failure |
| Clock/timezone bugs in slots | Store UTC, render in the park's timezone (`PARK_TZ`) |
| Windows dev machine (Docker volume perf, line endings) | `.gitattributes` with `* text=auto eol=lf`; use named volumes |
| iOS build needs an Apple account | Demo iOS via simulator/Expo Go; Android + web are the primary demos |
| Laptop RAM | Compose profiles: `core` (pg, mongo, redis, redpanda, connect) and `obs` (otel, grafana stack) |
| Push notifications on simulators | In-app Socket.IO toast as the guaranteed channel; push as a bonus |
| Scope creep | Phase gates; the AI planner only after phase 9 |
