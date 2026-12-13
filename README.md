# ParkPal - Theme Park Companion App

Theme park companion: live ride waits on a custom map, virtual return passes, a family height filter, rain alerts, and skip-the-line food pickup. Web, iOS and Android from one Expo codebase, plus a staff ops console.

## Architecture
- **Front end:** one Expo app (`apps/shell`) for web, iOS and Android. Each feature is a micro frontend (`packages/mfe-wait`, `mfe-pass`, `mfe-dining`, `mfe-ops`). On the web they also load at runtime through Module Federation (`apps/web-host`).
- **BFF:** two deployments of one BFF: guest (`:4000`) and ops (`:4001`). They serve REST `/api/v1` with OpenAPI, plus Socket.IO for live updates. They handle JWT auth, rate limits, per-user caching and payments.
- **Services:** rides, passes, dining and notifications, each owning its data. Postgres holds transactions, Mongo holds menus and notifications, and Redis holds caches, counters and live waits.
- **Streaming:** Debezium captures Postgres changes into Kafka (Redpanda). Services and the BFF consume them, with deduplication, retries and a dead-letter topic.
- **Observability:** OpenTelemetry sends traces, metrics and logs to Tempo, Prometheus and Loki. Grafana has 5 dashboards and 7 alerts that post to a webhook.

Design detail: [ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md](ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md). Decisions: `docs/adr/`. Build progress: [PROGRESS.md](PROGRESS.md).

## Prerequisites
- Node.js 22 or newer
- pnpm (`npm i -g pnpm`)
- Docker Desktop (with at least 6 GB of memory allocated if you run the `obs` profile)

## Run locally
```powershell
pnpm install
pnpm setup        # creates .env, starts core infra, waits until healthy
pnpm infra:obs    # optional: OTel collector, Prometheus, Loki, Tempo, Grafana
```

| Tool | URL |
|---|---|
| Redpanda Console (Kafka topics) | http://localhost:8080 |
| Kafka Connect / Debezium | http://localhost:8083 |
| Grafana | http://localhost:3001 (admin / `GRAFANA_ADMIN_PASSWORD` in `.env`) |
| Prometheus | http://localhost:9090 |

Then build and start the app:
```powershell
pnpm build
pnpm stack                                  # all 7 services with telemetry; logs in .logs/
pnpm --filter @parkpal/shell web            # guest app on http://localhost:8081
pnpm web:dev                                # web host + MFEs on http://localhost:3300
```
Outside park hours, run `$env:ENFORCE_OPENING_HOURS='false'; pnpm stack` so booking and ordering stay open.

### Demo accounts
`pnpm setup` seeds these. The password is `DEMO_PASSWORD` in your `.env`, which is generated per machine.

| Account | Use |
|---|---|
| `guest@demo.park` | Guest app: map, passes, food |
| `staff@demo.park` | Ops console: rides, pass capacity, alerts |
| `kitchen@demo.park` | Ops console: kitchen board |

## Repository layout
```
apps/        shell (Expo), web-host (Module Federation host)
packages/    config, contracts, ui, mfe-*, api-client
services/    shared, bff, ride-svc, pass-svc, dining-svc, notifier-svc, simulator
infra/       docker-compose, otel, prometheus, tempo, grafana, debezium, k6, k8s
docs/        adr, diagrams, evidence
```

## Checks
```powershell
pnpm lint
pnpm typecheck
pnpm test
```
Integration tests (need `pnpm infra:up`):
```powershell
pnpm test:int
```
End-to-end CDC check (needs infra, topics, connector and `pnpm build`):
```powershell
pnpm e2e:cdc
```

## Services
| Service | Port | Owns |
|---|---|---|
| ride-svc | 4101 | rides, live waits, status history |
| pass-svc | 4102 | slots, virtual passes, scheduler |
| dining-svc | 4103 | cafés, menus, orders |
| notifier-svc | 4104 | notifications, push tokens |
| simulator | 4105 | live footfall, demo scenarios (rain storm, surge) |
| Guest BFF | 4000 | public API for the app: `/api/v1`, docs at `/docs`, sockets at `/rt` |
| Ops BFF | 4001 | staff console API (`--mode=ops`) |

## Mocks
Third parties are optional in development. Each one degrades as described when its setting is empty.

| Integration | Setting | Without it |
|---|---|---|
| Stripe card payments | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Orders are pay-at-counter; the payment endpoint says cards aren't set up |
| Cloudflare Turnstile bot check | `TURNSTILE_SECRET` | Check skipped, with a warning in the BFF log |
| Weather (Open-Meteo, no key) | `WEATHER_ENABLED` | No rain alerts; the simulator's rain-storm scenario still drives them |
| Push notifications (Expo) | `EXPO_PUSH_URL` (defaults to Expo's public push API, no key) | Only devices that registered an Expo push token get pushes; the in-app list always works |
| Alert webhook (Slack/Discord) | `ALERT_WEBHOOK_URL` | Grafana posts to `node scripts/alert-sink.mjs` on :9099, which prints each alert |
| Legacy Java turnstiles | n/a | Not built; integration design is in the presentation (requirement 10) |

Ride footfall and waits come from the simulator (`services/simulator`), driven by the custom park in `data/park.config.json`.

## Evidence index (scoring requirements)
| # | Requirement | Evidence |
|---|---|---|
| 1 | Cross-platform front end | `apps/shell` (Expo Router: web, iOS, Android from one codebase), responsive tabs/side rail `apps/shell/src/app/(tabs)/_layout.tsx`, `packages/ui`; accessibility: `apps/shell/e2e/a11y.spec.ts` (axe WCAG 2.1 AA on 12 screens, keyboard order); proof: `pnpm --filter @parkpal/shell e2e` |
| 2 | MFE + BFF | `services/bff/src/app.ts` (one BFF module per MFE, guest/ops deployments); MFEs `packages/mfe-{wait,pass,dining,ops}` loaded by `apps/shell/src/shell/MfeBoundary.tsx` (flag + error boundary each), shared contract `packages/shell-sdk`; web runtime federation `apps/web-host` + `packages/config/rsbuild-mfe.mjs`; proof: `docs/evidence/gate6-mfe-swap.md` |
| 3 | BFF API protocol | REST `/api/v1` + OpenAPI (`services/bff/src/openapi.ts`, `/docs`), typed client `packages/api-client`, Socket.IO `services/bff/src/realtime.ts` |
| 4 | Caching | `services/pass-svc/src/slots.ts` (atomic Redis counters), `services/dining-svc/src/orders.ts` (menu cache-aside), `services/ride-svc/src/handlers.ts` (live waits), `services/bff/src/middleware.ts` (per-user response cache, `X-Cache`); hit ratios under load: `docs/evidence/gate7-observability.md` |
| 5 | Polyglot persistence | Postgres `packages/db/src/schema.ts` + `packages/db/migrations/`, Mongo `packages/db/src/mongo.ts`, Redis (row 4) |
| 6 | Event streaming + CDC | `packages/db/migrations/0001_cdc_publication.sql`, `infra/debezium/pg-connector.json`, `scripts/create-topics.mjs`, `services/shared/src/consumer.ts` (dedupe, retries, DLQ); proof: `pnpm e2e:cdc` |
| 7 | Code review + security scans | `.coderabbit.yaml`, `.github/workflows/security.yml` (CodeQL, Semgrep with project rule `.semgrep/parkpal.yml`, Gitleaks, Trivy, pnpm audit; actions pinned to SHAs); proof: `docs/evidence/gate8-security.md` (ZAP reports, planted NoSQL injection caught and fixed) |
| 8 | Observability + alerting | `services/shared/src/otel.ts`, custom metrics `services/shared/src/metrics.ts` + `services/*/src/metrics.ts`, 5 dashboards `infra/grafana/dashboards`, 7 alerts + webhook `infra/grafana/provisioning/alerting`, k6 `infra/k6`; proof: `docs/evidence/gate7-observability.md` |
| 9 | Deployment and scaling (slides) | [Slide deck (Canva)](https://www.canva.com/d/rL0A-q2UAHzpMRk) slides 3–7; [`docs/diagrams/04-deployment-scaling.md`](docs/diagrams/04-deployment-scaling.md); Helm chart [`infra/k8s/helm/parkpal/`](infra/k8s/helm/parkpal/) (HPA, KEDA lag + cron pre-scale, PDB); k6 numbers in `docs/evidence/gate7-observability.md` |
| 10 | Legacy Java turnstile integration (slides) | [Slide deck (Canva)](https://www.canva.com/d/rL0A-q2UAHzpMRk) slides 8–12; [`docs/diagrams/05-legacy-integration.md`](docs/diagrams/05-legacy-integration.md) (component + sequence diagrams, resilience patterns, strangler-fig path) |
| Custom data and map | | `data/park.config.json`, `data/map/park-map.svg` |
| Ops console | | `packages/mfe-ops` (KPIs, zone heatmap, alerts, ride pause/reopen, pass capacity, kitchen kanban), Ops BFF `services/bff/src/modules/ops.ts` |
