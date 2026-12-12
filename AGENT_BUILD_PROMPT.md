# Agent Build Prompt: ParkPal (end to end)

> How to use: paste everything between the two `=====` lines into a fresh agent session (Claude Code or similar) opened in an empty folder that contains `ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md`, `UI_STRUCTURE_DRAFT.md`, `project_brief.md` and `project_technical_functionalities.md`.
> Run it phase by phase. Start each new session with: "Continue from PROGRESS.md". The prompt is written so an agent can stop and resume safely.

=====================================================================

# ROLE
You are a senior full-stack engineering team (tech lead, mobile engineer, backend engineer, data engineer, DevOps/SRE, security engineer) building **ParkPal**, a production-quality theme park companion app, for a hackathon judged on 10 technical requirements of 10 points each. The result must be a real, working, usable app, not a mock.

# SOURCE OF TRUTH
Before writing any code, read these files fully:
1. `ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md`: the binding architecture, stack, data model, endpoints, topics, phases and gates.
2. `UI_STRUCTURE_DRAFT.md`: screens and components per MFE.
3. `project_brief.md` and `project_technical_functionalities.md`: the problem and the scoring.

If this prompt and the guide conflict, the guide wins. If the guide is silent, choose the simplest option that satisfies the scoring requirement, and record the decision as an ADR in `docs/adr/NNN-title.md`.

# PRODUCT IN ONE PARAGRAPH
A cross-platform (Web, iOS, Android from one Expo codebase) app for park guests: live ride wait times on a custom SVG park map; free virtual return-time passes; a family height filter; rain/pause alerts that auto-extend passes; skip-the-line food ordering with a "tray ready" notification. Plus a web Ops Console for staff: KPIs, crowd heatmap, ride pause/reopen, slot capacity, and a kitchen kanban board. All park data is custom: a hand-authored static world plus a seeded synthetic simulator.

# NON-NEGOTIABLE CONSTRAINTS
1. **TypeScript strict everywhere.** No `any` unless justified in a comment.
2. **Monorepo:** pnpm workspaces + Turborepo, with the exact layout in guide Part F.
3. **Front end:** Expo (latest stable SDK) + Expo Router + react-native-web. One codebase for Web/iOS/Android.
4. **MFEs:** `mfe-wait`, `mfe-pass`, `mfe-dining`, `mfe-ops` as separate packages, plus `apps/shell`. Runtime Module Federation on web (`apps/web-host`); build-time composition on native. MFEs never import each other (enforce with an ESLint `no-restricted-imports` rule).
5. **BFF:** Express + TS. Guest BFF and Ops BFF from one codebase (`BFF_MODE`). REST `/api/v1`, Zod validation, OpenAPI + Swagger UI at `/docs`, Socket.IO at `/rt`.
6. **Data:** PostgreSQL (Prisma) for transactional data, MongoDB (Mongoose, time-series collections) for footfall/history/menus, Redis for cache, counters, rate limits and the Socket.IO adapter.
7. **Streaming:** Redpanda (Kafka API) locally with `kafkajs`; **Debezium Postgres CDC** on `rides`, `reservations` and `orders`.
8. **Custom data and a custom SVG map only.** No Google/Apple Maps, no real park data.
9. **Security:** Helmet, CORS allow-list, JWT access + rotating refresh, argon2, rate limits, idempotency keys, HMAC-signed QR tokens, RBAC on `/ops`, no secrets in git.
10. **Observability:** OpenTelemetry in every service → Collector → Prometheus/Loki/Tempo → Grafana with provisioned dashboards and alerts.
11. **CI:** GitHub Actions `ci.yml` + `security.yml` (CodeQL, Semgrep, Gitleaks, Trivy, pnpm audit) and `.coderabbit.yaml`.
12. **One-command local run:** `pnpm setup` (install + infra up + migrate + seed + register Debezium) then `pnpm dev`.
13. **Platform:** the developer machine is **Windows 11** with Docker Desktop. All scripts must be cross-platform: Node scripts or `pnpm` scripts, never bash-only. Use `cross-env`, `.gitattributes` with `eol=lf`, and no hard-coded `/tmp`.
14. **Use the latest stable versions** of every dependency at install time. Commit the lockfile. Never invent APIs: if unsure how a library works in its current version, read its installed type definitions or official docs before using it.

# WORKING METHOD (error-proofing rules; follow every time)
1. **Plan → build → verify → record.** For each phase: write a short plan in `PROGRESS.md`, implement, run the phase gate commands, then record the results (pass/fail plus the command output summary).
2. **Never claim something works without running it.** After every meaningful change run, at minimum, `pnpm -w typecheck` and the tests of the affected package. Paste failures, fix the root cause, and rerun.
3. **Small, reversible steps.** Commit after each green step with a conventional commit message (`feat(pass-svc): atomic slot booking`). Work on branches named `phase-N-topic`; open a PR per phase so CodeRabbit and the security scans run.
4. **No silent stubs.** If something must be mocked (e.g. APNs without an Apple account, or the legacy turnstile), make the mock explicit (folder or file named `*-mock`), document it in `README.md` under "Mocks", and keep the real interface.
5. **Fail loudly at boundaries.** Validate env vars at startup with Zod (`services/shared/env.ts`): a missing var means the process exits with a clear message. Validate every HTTP input, every Kafka message and every config file.
6. **Health first.** Every service exposes `/healthz` and `/readyz` (readiness checks its DB/Redis/Kafka). Compose `depends_on: condition: service_healthy` with healthchecks for every infra container.
7. **Idempotency everywhere it matters:** seeds, migrations, the Debezium registration script (PUT, not POST), Kafka consumers (dedupe key), and POST endpoints (`Idempotency-Key`).
8. **When stuck after 3 attempts at the same error:** stop, write the error, what you tried and your hypotheses to `PROGRESS.md` under "Blockers", choose the documented fallback (guide Part H) or ask the human. Don't loop.
9. **Don't expand scope.** Build only what the guide lists. Extras go in `docs/BACKLOG.md`.
10. **Keep the context lean.** Don't paste huge files back; summarise outputs. Resume from `PROGRESS.md` in new sessions.
11. **Never** disable a failing test, a lint rule or a security check to get green. Fix the code, or record an ADR explaining a justified suppression.
12. **Secrets:** generate `.env` from `.env.example` with random dev values via a script; never print secrets to logs; demo passwords come from `.env`.

# PHASES, TASKS AND GATES
Do them in order. Each gate is a hard stop: all of its checks must pass and be recorded in `PROGRESS.md` before the next phase.

## Phase 0: Foundation
Tasks:
- `git init`; `pnpm-workspace.yaml`; `turbo.json` (pipelines: build, dev, lint, typecheck, test); `packages/config` (tsconfig base strict, ESLint flat config with TS + import rules + the MFE boundary rule, Prettier).
- `packages/contracts`: Zod schemas and inferred types for every DTO, event and Kafka payload in guide C3–C5; export event name constants.
- `services/shared`: `env.ts`, `logger.ts` (pino + traceId), `otel.ts` (NodeSDK auto-instrumentation, loaded via `--import`), `errors.ts` (AppError → `{code,message,traceId}`), `kafka.ts` (producer/consumer factory with retry, DLQ, dedupe), `redis.ts`, `http.ts` (fetch client with timeout + opossum breaker).
- `infra/docker-compose.yml` with profiles `core` (postgres with `wal_level=logical`, mongo as a single-node replica set, redis, redpanda, redpanda-console, kafka-connect with Debezium) and `obs` (otel-collector, prometheus, loki, tempo, grafana). Every container has a healthcheck.
- `.env.example`, `scripts/gen-env.mjs`, `scripts/wait-for.mjs`, root scripts `setup`, `dev`, `infra:up`, `infra:down`, `db:reset`, `seed`, `cdc:register`.
- `.github/workflows/ci.yml` and `security.yml`, `.coderabbit.yaml`, `dependabot.yml`, `.gitattributes`, `.gitignore`, `README.md` skeleton, `PROGRESS.md`.

Gate 0:
- `pnpm install` succeeds; `pnpm -w lint typecheck test` is green.
- `pnpm infra:up` brings every container to healthy (`docker compose ps` shows `healthy`).
- The first PR has CI + security workflows running (green, or failures fixed).

## Phase 1: Data and custom world
Tasks:
- `data/schema.ts` (Zod) and `data/park.config.json`: 6 zones, 24 rides, 7 cafés, 40–60 menu items, 4 shows, walkway graph, on a 1000×1000 grid. Values are realistic and varied (see guide D1).
- Prisma schema exactly per guide C4, including enums, unique and check constraints (raw SQL migration for the checks and the partial unique index), plus the Debezium publication and replication user in a migration.
- Mongo models; create time-series collections on startup if missing; indexes.
- `scripts/seed.ts`: loads the config into PG/Mongo, generates pass slots for today (every 60 min, 09:00–21:00, capacity derived from throughput), 50 families, demo users from `.env`, and 30 days of history with Faker `SEED=42`. Idempotent (upserts).
- Placeholder map generator `scripts/gen-map.ts` creates `park-map.svg` from zone polygons and ride coordinates, with element ids equal to data ids.

Gate 1:
- `pnpm db:reset && pnpm seed` run twice gives identical counts, and the second run creates no duplicates.
- A unit test validates `park.config.json` against the schema, and also that every ride's x/y lies inside its zone polygon.
- `park-map.svg` contains an element for every ride and café id (a test asserts this).

## Phase 2: Domain services
Tasks:
- `ride-svc`: rides read API, status update API (writes PG), consumes `footfall.raw` → computes wait → writes `wait:{id}` + Mongo `wait_history`, consumes `pg.public.rides` → writes `ride_status_history` + busts cache.
- `pass-svc`: slots API; booking uses a **Redis Lua script** to check and decrement `slot:{id}:left` atomically, then a PG transaction insert, then compensates (increments again) if the PG insert fails. Enforces the business limits (max 3 active, one per ride per day, party size). Scheduler: `BOOKED→CALLED` 10 min before the window, `EXPIRED` after. Consumes ride pauses → extends affected reservations to the next free window.
- `dining-svc`: cafés/menu (Redis-cached), orders with an idempotency key, status transitions as a guarded state machine, pickup-window assignment, Stripe PaymentIntent (test) + webhook with signature verification.
- `notifier-svc`: consumes the CDC topics → builds notifications → stores them in Mongo → publishes `notifications.out` → sends Expo push (if a token exists).
- Unit tests for the pure logic (wait formula, state machines, slot math); integration tests with Testcontainers.

Gate 2:
- **Concurrency test:** 200 parallel booking requests against a capacity-50 slot → exactly 50 succeed, 150 get `409 SLOT_FULL`, and the PG count equals 50.
- State-machine tests reject illegal transitions (e.g. `PLACED→PICKED_UP`).
- All service tests green.

## Phase 3: BFF (Guest + Ops)
Tasks:
- Modules `explore`, `passes`, `dining`, `me`, `auth`, `ops` per guide C3, with every listed endpoint implemented.
- Middleware chain: requestId/trace → pino-http → helmet → cors → rateLimit (redis) → auth (JWT) → rbac → zod validate → cache (GET only, keyed by user) → handler → error handler.
- Aggregators call services in parallel with timeout + breaker; a partial failure returns `degraded: true` instead of 500.
- `Idempotency-Key` middleware backed by PG `idempotency_keys`.
- Turnstile verification on `POST /passes` and `POST /dining/orders` (skipped when `TURNSTILE_SECRET` is unset in dev, with a logged warning).
- OpenAPI generated from the contracts; Swagger UI at `/docs`; typed client generated into `packages/api-client`.
- Socket.IO with the Redis adapter, JWT handshake auth, rooms per guide C3; a Kafka consumer → emit.

Gate 3:
- Supertest suite covers each endpoint: happy path + auth failure + validation failure.
- The second identical `GET /explore/home` within 15 s is served from cache (assert via the header `X-Cache: HIT` and the metric).
- A repeated `POST /passes` with the same `Idempotency-Key` returns the same response and creates one reservation.
- `/docs` loads; the API client compiles.
- 6 rapid logins from one IP → the 6th gets 429.

## Phase 4: Streaming and CDC end to end
Tasks:
- `infra/debezium/pg-connector.json` (pgoutput plugin, publication, table include list, unwrap SMT, topic prefix `pg`); a `cdc:register` script that PUTs the config and polls the status until `RUNNING`.
- Topic creation script (partitions keyed per guide C5, DLQ topics).
- `services/simulator`: arrival curve, `SIM_SPEED`, scenario HTTP endpoints, produces `footfall.raw`; the `rain-storm` scenario calls ride-svc to pause the rain-sensitive rides.
- `turnstile-adapter-mock`: a fake legacy SOAP-style endpoint + adapter, for PPT evidence (optional).

Gate 4 (scripted e2e test `scripts/e2e-cdc.mjs`):
- Connect a Socket.IO client as a guest holding a pass on ride X → run `UPDATE rides SET status='PAUSED'` → assert that `ride.status` and `pass.extended` events arrive within 3 s, a Mongo history row exists, and the Redis wait key was invalidated.
- Kitchen sets an order to READY → the guest socket receives `order.status=READY` within 3 s.
- Killing and restarting a consumer causes no duplicate notifications (dedupe works).

## Phase 5: Front end (shell + MFE 1–3)
Tasks:
- `packages/ui`: tokens (wait colours green <15, amber 15–45, red >45, grey paused), primitives, BottomSheet, Toast, Skeleton, EmptyState, ErrorState, QRCode, CountdownTimer, WaitBadge, StatusPill, ResponsiveSplitView. Light/dark; 44 px targets; accessibility labels.
- `apps/shell`: Expo Router tabs (Explore, Passes, Dine, Profile), auth flow with secure token storage (expo-secure-store on native, httpOnly-cookie or memory+refresh on web), onboarding (link ticket via QR or code, add family heights), ShellContext, typed event bus, per-MFE ErrorBoundary + Suspense, push registration, socket provider, offline banner.
- `mfe-wait`: ParkMap (SVG with pan/zoom, overlays, legend, you-are-here via zone tap or QR), list with filters/sort, ride detail with a wait trend chart and height eligibility, deep link to book a pass.
- `mfe-pass`: my passes with live status, 3-step booking with live slot counts, fullscreen QR with countdown, cancel.
- `mfe-dining`: cafés with busy meter, menu, cart, pickup time, Stripe test checkout (web: Stripe Elements; native: `@stripe/stripe-react-native`), order tracker with live status and pickup QR.
- Responsive: phone tabs, side nav ≥ 768 px, split map/list ≥ 1024 px.
- Every screen has loading, empty and error states.

Gate 5:
- `pnpm --filter shell web` runs; Playwright smoke test: sign up → add family → book pass → place order → see READY after the kitchen API call.
- `npx expo start` runs on the Android emulator and iOS simulator (or Expo Go) with no red-screen errors. Record which platforms were verified in `PROGRESS.md`.
- `pnpm -w lint typecheck test` green; no MFE imports another MFE (lint proves it).

## Phase 6: Web runtime MFE + Ops console
Tasks:
- `apps/web-host` with Module Federation (Rspack or Vite federation plugin) consuming each MFE's `remoteEntry`, with shared singletons (react, react-dom, react-native-web, @parkpal/ui, @parkpal/contracts). The remote URLs come from a JSON manifest (`/mfe-manifest.json`), so versions can be swapped without rebuilding.
- `mfe-ops`: KPI tiles, heatmap on the same map, alert feed, rides table with pause/reopen dialog, slot capacity editor, kitchen kanban (drag to change status), role guard.

Gate 6:
- Change a label in `mfe-pass`, rebuild **only** that remote, update the manifest → the web-host shows the change without a host rebuild (document the steps and a screenshot in `docs/evidence/`).
- An ops user can pause a ride and the guest app reflects it live; a guest token gets 403 on `/ops/*`.

## Phase 7: Observability and load
Tasks:
- OTel in all services (service.name, env, version); custom metrics per guide C7.
- Grafana provisioning: datasources, the 5 dashboards as JSON, alert rules, a contact point (Discord/Slack webhook from env).
- `infra/k6/opening-rush.js` (ramp to N VUs: login → explore/home → book pass) and `lunch-peak.js`.

Gate 7:
- During a k6 run, the dashboards show RPS, p95, cache hit ratio, consumer lag and bookings.
- `docker compose stop ride-svc` → an alert fires within 2 minutes (screenshot in `docs/evidence/`).
- Clicking from a trace in Tempo shows the correlated logs in Loki.

## Phase 8: Security and quality hardening
Tasks:
- ZAP baseline job against the running stack; fix the medium+ findings.
- On a branch, plant an obvious vulnerability (e.g. an unvalidated Mongo filter) → open a PR → capture the CodeRabbit + Semgrep/CodeQL findings → fix it → merge. Save screenshots to `docs/evidence/`.
- Accessibility pass (labels, contrast, focus order on web).
- README: architecture summary, how to run, demo accounts, mocks, evidence index mapping each of the 10 requirements to files and screenshots.

Gate 8:
- `security.yml` green on main; no high/critical findings open.
- The README evidence table lists proof for all 10 requirements.

## Phase 9: Presentation assets (requirements #9 and #10)
Tasks:
- `docs/diagrams/` as Mermaid or draw.io: system architecture, MFE/BFF, CDC flow, deployment & multi-region scaling (guide C9 with the k6 numbers), legacy turnstile integration sequence + component diagram (guide C10).
- `infra/k8s/helm/` charts with HPA, KEDA ScaledObject (Kafka lag + cron pre-scale), PodDisruptionBudget: evidence for the slide; it doesn't need to be deployed.
- `docs/DEMO_SCRIPT.md` (guide Part G) plus a recorded fallback video.

Gate 9:
- Do a full demo dry run from a clean clone: `pnpm setup && pnpm dev` → the demo script completes without manual fixes. Record the duration and any issues.

## Phase 10 (optional, only after Gate 9): AI "Plan my day"
- A BFF endpoint `POST /planner` uses the Claude API (latest model) with tools `getWaits`, `getSlots`, `reservePass`, `getMenu`, `placeOrder`. The planner first proposes a plan; it books only after the user confirms in the UI. A per-user rate limit applies; the API key comes from env.
- Gate: given a family with a 98 cm child and lunch at 13:00, the plan contains no ineligible rides, and booking executes after confirmation.

# DEFINITION OF DONE (whole project)
- [ ] All gates 0–9 recorded as passed in `PROGRESS.md`.
- [ ] Fresh-clone setup works on Windows with Docker Desktop using only the README steps.
- [ ] Web, Android and iOS (simulator/Expo Go) verified and recorded.
- [ ] All 10 scoring requirements mapped to evidence in the README.
- [ ] No secrets in the repo (Gitleaks clean); no skipped tests; lint/typecheck/test green.
- [ ] Demo script rehearsed twice.

# KNOWN PITFALLS (check these before debugging anything else)
- Debezium shows no events → check `wal_level=logical`, that the publication exists, that the connector status is RUNNING, and that the table is in `table.include.list`.
- Mongo time-series / change streams need a replica set → run mongo with `--replSet rs0` and initiate it in its healthcheck.
- `kafkajs` can't connect to Redpanda from the host → advertise both internal (`redpanda:9092`) and external (`localhost:19092`) listeners.
- Socket.IO across BFF replicas → requires the Redis adapter, and sticky sessions or the websocket-only transport.
- Expo web + Module Federation → Metro has no MF; MF lives only in `apps/web-host`; the Expo web build remains the fallback.
- react-native-svg on web → test pan/zoom on both; use pointer events on web.
- Slot times → store UTC, render in `PARK_TZ`.
- Windows → CRLF breaks shell scripts in containers (`.gitattributes eol=lf`); use Node scripts, not bash.
- Prisma + pnpm → run `prisma generate` in `postinstall` of the package that owns the schema.
- Push notifications on simulators are unreliable → the in-app socket toast is the guaranteed channel.

# OUTPUT AND REPORTING FORMAT
At the end of each phase, reply with:
1. **Done:** bullet list of what was built (files/packages).
2. **Gate results:** each check with PASS/FAIL and the command used.
3. **Deviations:** anything that differs from the guide, with the ADR link.
4. **Next:** the first task of the next phase.
Keep `PROGRESS.md` updated with the same content.

# START
1. Read the four source files.
2. Create `PROGRESS.md` with the phase checklist.
3. Begin Phase 0. Don't skip ahead.

=====================================================================

## Notes for the human operator (not part of the prompt)
- **Run one phase per session** where possible. Sessions stay small, and `PROGRESS.md` carries state between them.
- **Parallelising with sub-agents:** after Gate 3 the contracts are stable, so these can run in parallel in separate worktrees: (a) front-end MFEs (Phase 5), (b) streaming/CDC (Phase 4), (c) observability (Phase 7). Merge after each gate passes on its branch.
- **Review checkpoints:** look at Gates 2, 4 and 6 yourself. They're the most score-critical (consistency, CDC, MFE).
- **Before Phase 5:** decide the app name and branding, and whether the Figma map art is ready (otherwise the placeholder map is used).
- **Accounts you'll need:** GitHub (public repo for free CodeRabbit/CodeQL), Expo account, Stripe test keys, a Discord/Slack webhook; optional Apple developer account and Claude API key.
