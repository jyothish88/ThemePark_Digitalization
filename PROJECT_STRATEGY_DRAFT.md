# ParkPal — Theme Park Companion App
## Strategy, Architecture & Implementation Draft (v0.1 — for review)

> Brief #05 · Theme Parks · Live Ride Queue, Virtual Pass & Food Pickup
> Goal: a **working, usable** Web + iOS + Android app that scores on all 10 technical requirements (100 pts).

---

## 1. Executive Summary

| What | Decision |
|---|---|
| Product | One app for park guests: live wait times + map, free virtual return slots, height-based ride filter with rain-pause alerts, skip-the-line food ordering with "tray ready" push. Plus a small **staff/ops console** (web) to close rides, call virtual-pass windows and mark orders ready — this is what makes the demo *live*. |
| Front end | **Expo (React Native) + Expo Router + TypeScript**, one codebase → Web, iOS, Android. |
| MFE | 3 domain MFEs (Park Map & Wait, Virtual Pass, Park Dining) as independent packages in a monorepo, composed by a thin shell app. Web additionally loads them at runtime (Module Federation). |
| BFF | **Node.js + Express (TypeScript)**, REST + OpenAPI, plus WebSocket (Socket.IO) for live updates. |
| Data | **PostgreSQL** (tickets, reservations, orders — transactional) + **MongoDB** (footfall counts, ride status history — time-series/high-write) + **Redis** (wait-time cache, slot counters, rate limiting, pub/sub). |
| Events | **Kafka** (Redpanda locally) + **Debezium CDC** from Postgres → Kafka → notifier → push / WebSocket. |
| Quality & security | **CodeRabbit** (AI PR review) + GitHub Actions: ESLint, tests, **CodeQL**, **Semgrep**, **Trivy**, **Gitleaks**, `npm audit`, Dependabot. |
| Observability | **OpenTelemetry → Grafana stack** (Prometheus metrics, Loki logs, Tempo traces, Grafana dashboards + alerting). |
| Theory (PPT) | Kubernetes multi-region HA + KEDA autoscaling; legacy Java turnstile integration via anti-corruption-layer adapter. |

**Verdict on your stack: feasible and a good fit.** Every item maps to a scored requirement. My changes are refinements, not replacements (Section 3).

---

## 2. Problem → Product Mapping

| Guest pain | Feature | Workflow |
|---|---|---|
| Hours standing in hot queues | **Live Wait Times** | Map + list of rides, wait minutes refreshed live (WebSocket), color-coded, sorted by "shortest near me". |
| Missing rides / parades | **Virtual Pass** | Reserve a free 1-hour return window (limit N active passes per ticket). Push: "Your window for *Thunder Loop* opens in 10 min". |
| Kids too short, wasted walks | **Family Height Filter** | Add family members + heights once; rides auto-filtered (✅ all can ride / ⚠ some can't / ❌). |
| Ride closes in rain | **Weather / Pause Alerts** | Ops (or weather API trigger) pauses ride → CDC event → push to everyone who has a pass or favourite on it; pass auto-extended. |
| Crowded lunch counters | **Skip-the-line Dining** | Browse nearby cafés, order, pick a pickup time, pay (Stripe test mode), get push "Tray ready at window 3" with order QR. |
| Park ops blind to crowds | **Ops Console** (web) | Live footfall heatmap, close/reopen ride, call next pass batch, kitchen order board. |

**Optional "Agentic AI" differentiator** (hackathon title says *Agentic AI & Skills*): a **"Plan my day" assistant** — given family heights, current waits, open slots and a lunch time, an LLM agent with tools (`getWaits`, `reservePass`, `placeOrder`) proposes and books an itinerary. Low effort on top of the BFF, high judging impact. Not in the 10 scored items, so do it last.

---

## 3. Tech Stack Review — Your Choices vs. Recommendations

| Your choice | Verdict | Recommendation / refinement | Why |
|---|---|---|---|
| React Native Expo | ✅ Keep | Expo SDK (latest) + **Expo Router** + **TypeScript** + `react-native-web`. Use **EAS Build** for iOS/Android binaries, static web export to any CDN. | True single codebase for all 3 platforms = full 10 pts on #1. Expo Router gives file-based routing that works identically on web and native. |
| *(MFE not mentioned)* | ⚠ Gap | **Monorepo (pnpm/Turborepo)** with each MFE as its own package (`@parkpal/mfe-wait`, `@parkpal/mfe-pass`, `@parkpal/mfe-dining`), own team ownership, own BFF routes, own tests, independently versioned. **Web**: runtime composition with Module Federation (Expo web via Metro is limited → host the web shell with **Rspack/Re.Pack** or a small Vite host). **Native**: build-time composition (app stores don't allow downloading arbitrary JS anyway; Re.Pack is the option if you want runtime federation on native too). | MFE on React Native is the hardest requirement. Be honest in the PPT: "runtime MFE on web, build-time MFE on native" is the industry-accepted answer and avoids a fragile demo. |
| Node / Express | ✅ Keep | **Express + TypeScript**, **Zod** validation, OpenAPI (generated from Zod) + Swagger UI. Split into: `bff` (UI-shaped aggregation) and 3 small domain services (`ride-svc`, `pass-svc`, `dining-svc`). | BFF must aggregate & shape for the UI; domain services own data. Swagger UI is easy evidence for #3. Fastify/NestJS are fine too, but Express is what you know — speed matters. |
| REST APIs | ✅ Keep | REST for commands/queries + **WebSocket (Socket.IO)** for live waits/alerts. Optional: one GraphQL endpoint is *not* needed. | #3 accepts REST. Live data needs push, not polling. |
| MongoDB + PostgreSQL | ✅ Keep | **Postgres**: tickets, wristbands, family members, pass slots, reservations, orders, payments (ACID, unique constraints prevent double-booking). **MongoDB**: footfall counts (time-series collection), ride status history, wait-time history, menu catalogue (flexible schema). ORM: **Prisma** or **Drizzle** (PG) + **Mongoose** (Mongo). | Exactly what the brief asks for #5; each DB has a clear, defensible reason. |
| Redis | ✅ Keep | Uses: (1) wait-time cache, TTL 15–30 s; (2) **slot capacity counters** with atomic `DECR`/Lua (prevents overbooking at 9 AM rush); (3) rate limiting (`rate-limit-redis`); (4) Socket.IO adapter for horizontal scale; (5) BFF response cache. | One component scores #4 and supports #6 and security. |
| Kafka | ✅ Keep, with tweak | **Redpanda** (Kafka-API compatible, single container, no ZooKeeper) for local/demo; real **Kafka (KRaft)** or Confluent Cloud/MSK in the PPT. **Debezium** (Kafka Connect) for CDC on Postgres `rides`, `reservations`, `orders` tables. `kafkajs` client in Node. | Kafka is heavy on a laptop; Redpanda keeps the demo stable with identical code. Debezium = real CDC (not just "we publish events"), which is what #6 explicitly names. |
| CodeRabbit agent | ✅ Keep, insufficient alone | CodeRabbit = AI code review on PRs. Add a GitHub Actions pipeline for **security scanning**: CodeQL (SAST), Semgrep, Gitleaks (secrets), Trivy (container + IaC), `npm audit`/Dependabot (SCA), optional SonarCloud quality gate, OWASP ZAP baseline (DAST) against staging. | #7 asks for code review **and** cybersecurity scanning. CodeRabbit covers only the first half. |
| Grafana or OpenObserve | ✅ Pick **Grafana stack** | **OpenTelemetry SDK** in every Node service → OTel Collector → **Prometheus** (metrics), **Loki** (logs, via pino), **Tempo** (traces) → **Grafana** dashboards + **Grafana Alerting** (to Slack/Discord/email). | Evaluators recognise Grafana; it covers logs + metrics + traces + alerts. OpenObserve is lighter (one binary) — a valid fallback if laptop RAM is tight. Using OTel keeps you vendor-neutral either way. |

### Additions I recommend

| Area | Tool | Purpose |
|---|---|---|
| Auth | **JWT (access + refresh)**, bcrypt/argon2; ticket QR / wristband ID linked to account. (Or Clerk/Supabase Auth to save time.) | Guest login, staff roles (RBAC). |
| Push notifications | **Expo Notifications** (FCM/APNs) + Web Push; in-app via Socket.IO | "Window open", "tray ready", "ride paused". |
| Maps | `react-native-maps` (native) + custom SVG park map (works the same on web) | A themed SVG map is easier & prettier than Google Maps for a fictional park. |
| Payments | **Stripe** (test mode) | Food orders. |
| Weather | **OpenWeatherMap** / Open-Meteo (free) | Auto rain-pause trigger. |
| Bot protection | Redis rate limits + **Cloudflare Turnstile** on pass booking + per-ticket limits + Helmet + CORS | "Prevent ticket bots". |
| Load testing | **k6** | Prove morning-spike handling; numbers go into PPT #9. |
| Local infra | **Docker Compose** | One command brings up everything. |
| UI kit | Tamagui or NativeWind (Tailwind for RN) | Responsive across phone/tablet/desktop. |

---

## 4. Architecture Overview

```
 ╔═════════════════════════ FRONT-END LAYER (one Expo codebase) ═════════════════════════════╗
 ║  Channels:   iOS app      Android app      Web / PWA            Ops Console (web, staff)    ║
 ║  ┌──────────────────── SHELL / HOST APP (owned by platform team) ─────────────────────┐    ║
 ║  │ Expo Router · auth/session · nav & tabs · theme/design system · push · event bus    │    ║
 ║  │ ErrorBoundary per MFE · feature flags · MFE loader (web: Module Federation remote)  │    ║
 ║  └───────┬──────────────────────┬───────────────────────┬──────────────────┬──────────┘    ║
 ║   ┌──────▼───────┐      ┌───────▼──────┐        ┌───────▼──────┐   ┌───────▼──────┐        ║
 ║   │ MFE 1        │      │ MFE 2        │        │ MFE 3        │   │ MFE 4 (web)  │        ║
 ║   │ Park Map &   │      │ Virtual Pass │        │ Park Dining  │   │ Ops Console  │        ║
 ║   │ Wait         │      │              │        │              │   │              │        ║
 ║   └──────┬───────┘      └───────┬──────┘        └───────┬──────┘   └───────┬──────┘        ║
 ╚══════════│══════════════════════│═══════════════════════│══════════════════│═══════════════╝
            │ REST /api/v1 + WS     │                       │                  │
 ╔══════════▼══════════════════════▼═══════════════════════▼══════════════════▼═══════════════╗
 ║  EDGE: API Gateway / Ingress — TLS · WAF · Turnstile bot check · Redis rate limit · JWT     ║
 ╠════════════════════════════════════════════════════════════════════════════════════════════╣
 ║  BFF LAYER (Express + TS)                                                                   ║
 ║   ┌─────────────────────── Guest BFF ───────────────────────┐   ┌──── Ops BFF ────┐          ║
 ║   │ /explore/*  ←→ MFE 1  │ /passes/* ←→ MFE 2 │ /dining/* ←→ MFE 3 │ │ /ops/* ←→ MFE 4 │          ║
 ║   │ aggregation · UI-shaped DTOs · Redis response cache     │   │ RBAC staff only │          ║
 ║   │ Socket.IO gateway (rooms: ride:*, user:*, order:*)      │   │ bulk/admin APIs │          ║
 ║   └──────────────────────────────────────────────────────────┘   └─────────────────┘          ║
 ╚══════┬──────────────────────┬────────────────────────┬──────────────────────────────────────╝
        │ internal REST         │                        │
 DOMAIN SERVICES:   ride-svc                 pass-svc                dining-svc            notifier-svc
                 │    │                   │                       │                     ▲
             MongoDB  Redis           PostgreSQL ◄── Debezium CDC ──► Kafka topics ─────┘
          (footfall, (waits,          (tickets, passes,           ride.status, pass.window,
           history)  slots)            orders, payments)           order.status, footfall.raw
                                              │
                                   turnstile-adapter ──► On-prem Legacy Java Turnstile (SOAP/REST)  [PPT]

         All services ──OTel──► Collector ──► Prometheus · Loki · Tempo ──► Grafana (dashboards + alerts)
```

### Key event flows
1. **Ride paused for rain**: Ops/weather job updates `rides.status` in Postgres → Debezium emits change → `ride.status` topic → `notifier` finds affected pass holders → push + WebSocket; `pass-svc` extends their windows; `ride-svc` writes history to Mongo; BFF invalidates Redis cache.
2. **Virtual pass window opens**: scheduler marks reservation `CALLED` → CDC → `pass.window` → push "Head to Thunder Loop now (10:40–11:40)".
3. **Tray ready**: kitchen board marks order `READY` → CDC → `order.status` → push with pickup window + QR.
4. **Live wait times**: turnstile/footfall simulator → `footfall.raw` → `ride-svc` computes wait (queue count ÷ throughput) → Redis + Mongo → Socket.IO broadcast.

### 4.1 MFE layer: detail (Requirement #2)

**MFE inventory: one MFE per business domain, each owned end to end (UI → BFF routes → service → DB)**

| MFE | Package | Screens | Talks to BFF routes | Domain service | Data |
|---|---|---|---|---|---|
| Shell / Host | `apps/shell` | Auth, onboarding, profile, tabs, notifications | `/auth/*`, `/me/*` | bff (auth module) | PG users, family |
| **MFE 1 Park Map & Wait** | `packages/mfe-wait` | Map, ride list, ride detail, height filter | `/explore/*` + WS `ride:*` | ride-svc | Redis waits, Mongo history |
| **MFE 2 Virtual Pass** | `packages/mfe-pass` | My passes, booking stepper, pass QR | `/passes/*` + WS `user:*` | pass-svc | PG slots/reservations, Redis counters |
| **MFE 3 Park Dining** | `packages/mfe-dining` | Cafés, menu, cart, checkout, order tracking | `/dining/*` + WS `order:*` | dining-svc | PG orders, Mongo menus |
| **MFE 4 Ops Console** (web) | `packages/mfe-ops` | KPIs, heatmap, ride control, kitchen board | Ops BFF `/ops/*` | all | all (read) |

**How each MFE is built**
```
packages/mfe-pass/
├─ src/
│  ├─ routes.tsx        # the only public export: screens + route config the shell mounts
│  ├─ screens/          # MyPasses, BookPass, PassQR
│  ├─ components/       # SlotPicker, PassCard ... (private to this MFE)
│  ├─ api/              # typed client for /passes/* only (generated from BFF OpenAPI)
│  ├─ state/            # its own store (Zustand) + TanStack Query cache
│  └─ events.ts         # events it publishes/listens to on the shell event bus
├─ package.json         # own version, own tests, own CI job
└─ module-federation.config.ts   # exposes ./routes as a web remote
```

**Composition (how the shell loads MFEs)**
| Platform | Method | Why |
|---|---|---|
| Web | **Runtime**: Module Federation. The shell (host) loads `remoteEntry.js` of each MFE from its own CDN path, e.g. `/mfe/pass/1.4.0/`. Each MFE can deploy without redeploying the shell. | True independent deployment |
| iOS / Android | **Build-time**: MFEs are npm workspace packages bundled into the app; JS-only changes ship via **EAS Update (OTA)** per channel. Re.Pack federation is a stretch goal. | App-store rules; stable demo |

**MFE contract rules (keep them decoupled)**
1. An MFE never imports another MFE. Cross-navigation uses **deep links** only: `parkpal://passes/book?ride=thunder-loop`.
2. Shared state lives only in the shell and is exposed via a small `ShellContext`: `user`, `family`, `ticket`, `notify()`, `navigate()`.
3. Cross-MFE signals go over a typed **event bus** (`pass:booked`, `order:ready`, `ride:paused`). Example: Dining listens for `pass:booked` to suggest food near that ride.
4. Shared UI only via `packages/ui` (the design system) as a **singleton** shared dependency (React, RN, ui) so versions don't clash.
5. Each MFE is wrapped in an `ErrorBoundary` + `Suspense` fallback: if Dining fails to load, Explore and Passes still work.
6. Feature flags per MFE (e.g. disable Dining when kitchens close).

### 4.2 BFF layer: detail (Requirements #2 and #3)

**Why a BFF:** mobile screens need small, pre-shaped payloads (battery/network), web needs richer ones, and ops needs admin data. The BFF hides 4 domain services + 3 datastores behind **one API per experience**.

**Two BFFs, one codebase, separately deployed**
| BFF | Consumers | Responsibility |
|---|---|---|
| **Guest BFF** | MFE 1–3 + shell (iOS, Android, web) | Auth/JWT, aggregation, UI-shaped DTOs, Redis response cache, Socket.IO gateway, rate limits per ticket |
| **Ops BFF** | MFE 4 | RBAC (staff/kitchen/admin), bulk and control actions, heavier analytics queries |

The `X-Client: ios|android|web` header lets the Guest BFF trim payloads (e.g. smaller images and fewer fields on mobile).

**Internal structure (one module per MFE, so ownership matches)**
```
services/bff/src/
├─ app.ts                 # express, helmet, cors, pino-http, OTel, error handler
├─ middleware/            # auth(jwt), rbac, rateLimit(redis), validate(zod), cache(redis)
├─ modules/
│  ├─ explore/            # ← MFE 1   routes.ts · controller.ts · aggregator.ts · dto.ts
│  ├─ passes/             # ← MFE 2
│  ├─ dining/             # ← MFE 3
│  ├─ me/                 # ← shell
│  └─ ops/                # ← MFE 4 (mounted only in the ops deployment)
├─ clients/               # typed HTTP clients to ride-svc, pass-svc, dining-svc (timeout + circuit breaker)
├─ realtime/              # Socket.IO + Redis adapter; consumes Kafka → emits to rooms
└─ openapi/               # generated from Zod → Swagger UI at /docs
```

**Example: aggregation endpoint (what makes it a BFF, not a proxy)**
`GET /api/v1/explore/home` (one call fills the whole Explore screen)
```
BFF in parallel:  ride-svc  → rides + live waits (Redis)
                  pass-svc  → user's active passes
                  me        → family heights
                  weather   → rain forecast (cached 5 min)
BFF composes:     each ride gets { waitMin, status, canRide: ["You","Dad"], hasPass: true }
Response:         ~3 KB, cached per user 15 s, ETag
```

**Guest BFF REST surface (v1)**
| MFE | Endpoints |
|---|---|
| Shell | `POST /auth/login` · `POST /auth/refresh` · `POST /tickets/link` · `GET/PUT /me/family` · `PUT /me/notifications` |
| Explore | `GET /explore/home` · `GET /explore/rides?fitsFamily=true&zone=` · `GET /explore/rides/:id` (detail + wait trend + eligibility) · `GET /explore/map` (SVG overlay data) |
| Passes | `GET /passes` · `GET /passes/slots?rideId=` · `POST /passes` (Idempotency-Key, bot token) · `DELETE /passes/:id` · `GET /passes/:id/qr` |
| Dining | `GET /dining/cafes?near=zone` · `GET /dining/cafes/:id/menu` · `POST /dining/orders` (Idempotency-Key) · `GET /dining/orders/:id` · `POST /dining/payments/intent` |
| Realtime | WS `/rt`: rooms `ride:{id}`, `user:{id}`, `order:{id}`; events `wait.updated`, `ride.paused`, `pass.window.open`, `order.ready` |

**Ops BFF**: `GET /ops/kpis` · `GET /ops/heatmap` · `PATCH /ops/rides/:id/status` · `POST /ops/passes/call-batch` · `PATCH /ops/orders/:id/status` · `PUT /ops/slots/:id/capacity`.

**API conventions:** `/api/v1` versioning · JSON error schema `{code, message, traceId}` · cursor pagination · `Idempotency-Key` on POSTs (prevents double booking on retry) · ETag/304 · OpenAPI 3 + Swagger UI · typed client auto-generated into each MFE's `api/` folder.

**Request lifecycle**
```
MFE → Gateway (TLS, WAF, rate-limit) → BFF middleware (JWT → RBAC → Zod validate → Redis cache?)
   → hit: return cached DTO
   → miss: aggregator calls domain services in parallel (timeout 800 ms, circuit breaker, partial fallback)
   → shape DTO per client → cache → respond (traceId in header, spans to Tempo)
```

### 4.3 How MFE + BFF map to deployment (feeds PPT #9)
| Unit | Deploy target | Scales on |
|---|---|---|
| Shell + MFE remotes (web) | CDN (each MFE its own versioned path) | CDN |
| Native app | App stores + EAS Update channels | n/a |
| Guest BFF | K8s Deployment, HPA | RPS / CPU, pre-scaled before park opening |
| Ops BFF | K8s Deployment, 2 replicas | CPU |
| Domain services | K8s Deployments | HPA + KEDA (Kafka lag) |
| CI | One pipeline per package (Turborepo affected-only builds) | — |

---

## 5. Requirement-by-Requirement Implementation Plan (100 pts)

| # | Requirement | How we implement | Evidence for judges |
|---|---|---|---|
| 1 | Cross-platform FE | Expo + Expo Router + react-native-web; responsive layout (1-col phone, 2-col tablet, sidebar desktop). | Same app running live in browser, Android emulator/phone (Expo Go/EAS build), iOS simulator. |
| 2 | MFE + BFF | 3 MFE packages + shell; web runtime federation; dedicated BFF per client surface (guest BFF, ops BFF — same codebase, separate routes/deploys). | Monorepo tree, independent builds/versions, diagram. |
| 3 | BFF protocol | REST + OpenAPI 3 + Swagger UI, Zod validation, versioned `/api/v1`, consistent error schema. | Live Swagger page. |
| 4 | Caching | Redis: cache-aside for waits/menus (TTL), atomic slot counters, HTTP ETag; client-side TanStack Query cache. | Grafana panel: cache hit ratio, p95 latency with vs without cache. |
| 5 | Polyglot persistence | Postgres (transactional) + MongoDB (time-series/history/catalogue). | ER diagram + Mongo collections, justification table. |
| 6 | Event streaming + CDC | Kafka/Redpanda + Debezium Postgres connector + consumers; outbox-free since CDC reads WAL. | Redpanda Console showing topics live; trigger ride close → phone buzzes. |
| 7 | Code review + security | CodeRabbit on every PR + GH Actions: lint, test, CodeQL, Semgrep, Gitleaks, Trivy, npm audit, Dependabot, ZAP baseline. Branch protection requires all green. | Screenshots of a PR with CodeRabbit comments + a deliberately caught vulnerability. |
| 8 | Observability + alerting | OTel traces/metrics/logs → Grafana; dashboards: park-opening traffic, Kafka consumer lag, error rate, p95 latency, slot sell-out; alerts → Slack/Discord. | Live dashboard during a k6 spike; alert fires on demo. |
| 9 | Deployment & scaling (PPT) | Kubernetes (EKS/GKE/AKS), Helm + ArgoCD (GitOps); HPA on CPU/RPS + **KEDA on Kafka lag**; **scheduled pre-scaling** 30 min before park opening; CDN for web; Redis cluster; PG primary + read replicas; Mongo replica set; multi-region **active-active for reads / active-passive for writes** (per-park home region), Route 53/Cloud DNS failover; circuit breakers, queue-based load levelling for booking spikes; k6 results. | Diagram + numbers. |
| 10 | Legacy integration (PPT) | **Turnstile adapter** service (anti-corruption layer) in front of on-prem Java turnstile API (SOAP/REST) via site-to-site VPN/mTLS; translates models; **circuit breaker + retry + timeout**; caches valid-ticket list in Redis for offline validation if link drops; async sync of entry events into Kafka; strangler-fig path to modernise. AI layer stays in cloud, legacy untouched. | Sequence diagram: wristband tap → adapter → legacy → event → app "Welcome!". |

---

## 6. Data Model (first cut)

**PostgreSQL**
- `users(id, email, password_hash, role)`
- `tickets(id, user_id, park_day, wristband_id, status)`
- `family_members(id, user_id, name, height_cm)`
- `rides(id, name, zone, min_height_cm, throughput_per_hr, status[OPEN|PAUSED|CLOSED], lat, lng)`
- `pass_slots(id, ride_id, window_start, window_end, capacity, booked)`
- `reservations(id, ticket_id, slot_id, party_size, status[BOOKED|CALLED|USED|EXPIRED|CANCELLED])` — unique (ticket_id, ride_id, day)
- `cafes`, `orders(id, user_id, cafe_id, pickup_at, status[PLACED|PREPARING|READY|PICKED_UP], total)`, `order_items`, `payments`

**MongoDB**
- `footfall` (time-series): `{ rideId, ts, queueCount, entries }`
- `ride_status_history`: `{ rideId, from, to, reason, ts }`
- `wait_history`: for charts & AI predictions
- `menus`: flexible item/allergen documents

**Redis keys**: `wait:{rideId}`, `slots:{slotId}:remaining`, `rl:{ip|ticket}`, `menu:{cafeId}`.

---

## 7. Repository Structure

```
parkpal/
├─ apps/
│  ├─ mobile-web/          # Expo shell (iOS/Android/Web)
│  └─ web-host/            # Module Federation host for web runtime MFEs
├─ packages/
│  ├─ mfe-wait/            # Park Map & Wait MFE
│  ├─ mfe-pass/            # Virtual Pass MFE
│  ├─ mfe-dining/          # Park Dining MFE
│  ├─ ui/                  # shared design system
│  └─ api-client/          # typed client generated from OpenAPI
├─ services/
│  ├─ bff/  ride-svc/  pass-svc/  dining-svc/  notifier-svc/
│  └─ simulator/           # footfall + turnstile simulator for the demo
├─ infra/
│  ├─ docker-compose.yml   # pg, mongo, redis, redpanda, debezium, grafana stack
│  ├─ grafana/ (dashboards, alerts)   k8s/ (helm charts for PPT)
└─ .github/workflows/      # ci.yml, security.yml  + .coderabbit.yaml
```

---

## 8. Phased Delivery Plan

| Phase | Scope | Points unlocked |
|---|---|---|
| **0. Foundation** (day 1) | Monorepo, Docker Compose, CI skeleton, CodeRabbit + security workflows. | #7 early (every later PR generates evidence). |
| **1. Core backend** | Postgres + Mongo schemas, BFF + services, REST + Swagger, Redis cache, auth. | #3, #4, #5 |
| **2. Front end** | Expo shell + 3 MFEs: map/waits, height filter, pass booking, dining ordering; responsive. | #1, #2 |
| **3. Real-time** | Redpanda + Debezium CDC, notifier, Socket.IO, Expo push; simulator. | #6 |
| **4. Observability** | OTel, Grafana dashboards, alerts, k6 spike test. | #8 |
| **5. Ops console + polish** | Staff console, Stripe test, weather trigger, UX polish. (Optional AI day planner.) | Usability / wow |
| **6. PPT** | Deployment & scaling diagram, legacy integration diagram, demo script. | #9, #10 |

**Demo script (5 min):** login → add kids' heights (rides filter) → book virtual pass → order lunch → ops console pauses ride for rain → phone gets push instantly → kitchen marks ready → push → Grafana shows k6 morning spike + alert firing → GitHub PR showing CodeRabbit + scan findings.

---

## 9. Third-Party Integrations Summary

| Integration | Use | Cost |
|---|---|---|
| Expo / EAS | Builds, OTA updates, push | Free tier |
| FCM / APNs | Push delivery | Free (APNs needs Apple dev account; use Android + web push if not) |
| Stripe | Food payments (test mode) | Free in test |
| OpenWeatherMap / Open-Meteo | Rain auto-pause | Free |
| Cloudflare Turnstile | Bot protection on booking | Free |
| CodeRabbit | AI PR review | Free for public repos |
| GitHub Actions + CodeQL + Dependabot | CI & security | Free for public repos |
| Semgrep, Gitleaks, Trivy, OWASP ZAP | SAST, secrets, container, DAST | Free / OSS |
| Grafana stack (or Grafana Cloud free) | Observability | OSS / free tier |
| Slack/Discord webhook | Alert destination | Free |
| Claude API (optional) | AI day-planner agent | Pay-per-use |

---

## 10. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| MFE on native is immature | Build-time composition on native, runtime on web; explain clearly in PPT. |
| Laptop can't run Kafka + 2 DBs + Grafana | Redpanda instead of Kafka; OpenObserve instead of full Grafana stack as fallback; or managed free tiers (Neon PG, Mongo Atlas, Upstash Redis, Grafana Cloud). |
| iOS build needs Apple account | Demo iOS via simulator / Expo Go; Android + Web are fully demoable. |
| Too much scope | Follow phase order; each phase unlocks points independently. AI planner only if time remains. |
| Double-booking at opening rush | Redis atomic decrement + Postgres unique constraint + transactional insert. |

---

## 11. Custom Datasets & Custom Park Map (project-wide rule)

All park data and the map are **our own**. No real-park data, no Google Maps tiles.

### 11.1 Principle: one source of truth, three layers
```
data/park.config.json   ← hand-authored "static world": zones, rides, cafés, menus, coordinates
        │
        ├── seed script  → PostgreSQL (rides, slots, cafés, tickets, demo users)
        │                → MongoDB   (menus, 30 days of synthetic history)
        │
        └── simulator    → Kafka footfall.raw (live, during demo) → waits in Redis/Mongo
map/park-map.svg        ← drawn once; every ride/café has an SVG element id == its data id
```
Map and data share **one coordinate system** (e.g. a 1000×1000 grid). Each ride in `park.config.json` has `{ "id": "thunder-loop", "x": 412, "y": 288, "zone": "adventure" }`. The SVG uses `id="thunder-loop"`. The app finds the element by id and colours it by wait time. No GPS is needed.

### 11.2 Static dataset (hand-authored, version-controlled)
| Entity | Count (suggested) | Key fields |
|---|---|---|
| Zones | 5–6 (Adventure, Kids Land, Water World, Fantasy, Food Court) | id, name, colour, polygon |
| Rides | 20–25 | id, zone, type, min_height_cm, throughput_per_hr, duration_min, thrill_level, x/y, rain_sensitive |
| Cafés | 6–8 | id, zone, x/y, prep_capacity_per_15min, opening hours |
| Menu items | 40–60 | id, cafe_id, price, prep_min, veg/allergens, image |
| Shows/parades | 3–5 | times, route (polyline on the map) |
| Paths | graph of walkway nodes/edges | used for walking-time estimates ("6 min away") |

How to author it: write the JSON by hand or ask an LLM to draft it, then review it. Validate it with a **Zod schema** in CI, so a typo can't break the seed. Images can be AI-generated or come from free/CC0 icon sets.

### 11.3 Dynamic / synthetic dataset (generated by code)
Generate it with **@faker-js/faker** and a **fixed random seed**, so it is reproducible and the demo looks the same every run.
- **Footfall curve per ride:** time-of-day profile (opening rush 9–11, lunch dip, afternoon peak, evening drop) × ride popularity × weekday/weekend factor × random noise.
- **Wait minutes** = queue length ÷ (throughput/60). The formula stays honest, so the numbers are explainable.
- **Weather events:** random rain windows that pause `rain_sensitive` rides.
- **Guests/tickets:** 50 demo families with kids' heights (a spread from 90 to 160 cm, so the filter shows all 3 states).
- **History:** 30 days back-filled into Mongo time-series collections for charts, the ops heatmap and the optional AI wait prediction.
- **Orders:** synthetic lunch orders peaking 12:00–13:30 to stress the kitchen board.

The simulator has a **speed knob** (e.g. 1 park hour = 1 real minute) and **scenario presets** (`opening-rush`, `rain-storm`, `lunch-peak`), so the demo and k6 tests can trigger events on demand.

### 11.4 Custom map: approach
| Option | Effort | Web + native | Verdict |
|---|---|---|---|
| **Hand-drawn SVG** (Figma/Inkscape/Illustrator → export) rendered with `react-native-svg` | Medium | ✅ identical everywhere | **Recommended** |
| Raster image + absolute-positioned pins | Low | ✅ | Fallback; markers blur when zoomed |
| Fake GeoJSON on MapLibre with a custom style | High | partial on web | Overkill |
| Google/Apple Maps | — | — | Rejected: not custom |

Recommended pipeline:
1. Sketch the layout in **Figma** (zones, lake, paths, entrance, ride icons). Name each layer by its data id.
2. Export the SVG and clean it with **SVGO** (keep ids).
3. In the app, the `ParkMap` component in mfe-wait renders the SVG with `react-native-svg`. Pan and zoom use `react-native-gesture-handler` + `reanimated` (both work on web too).
4. Overlay layers from data: wait-time colour (green/amber/red), a height-filter dim, a paused-ride icon, a café "open/busy" badge, and a crowd heatmap for the ops console.
5. "You are here": the user taps a zone or scans a QR code posted at a signpost. GPS → map transform is a stretch goal.
6. Walking time: Dijkstra over the walkway graph from 11.2.

### 11.5 Where it lives in the repo
```
data/park.config.json  data/schema.ts      # static world + Zod schema
map/park-map.svg       map/source.fig link # map asset
services/simulator/                        # synthetic generator + scenarios
scripts/seed.ts                            # loads PG + Mongo from park.config.json
```

---

## 12. Open Questions for You

1. Team size and deadline? (Decides whether we split into 3 domain services or one modular BFF.)
2. Do you have an Apple developer account, or is Android + Web demo acceptable?
3. Local Docker for everything, or managed free tiers (Atlas, Neon, Upstash, Grafana Cloud)?
4. Include the optional AI "Plan my day" agent?
5. App name/branding — "ParkPal" is a placeholder.
