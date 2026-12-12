# ParkPal

Theme park companion: live ride waits on a custom map, virtual return passes, a family height filter, rain alerts, and skip-the-line food pickup. Web, iOS and Android from one Expo codebase, plus a staff ops console.

Architecture: see [ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md](ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md). Build progress: [PROGRESS.md](PROGRESS.md).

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
None yet.

## Evidence index (scoring requirements)
| # | Requirement | Evidence |
|---|---|---|
| 7 | Code review and security scans | `.coderabbit.yaml`, `.github/workflows/security.yml` |
| 8 | Observability + alerting | `services/shared/src/otel.ts` (traces, metrics, logs over OTLP), `services/shared/src/metrics.ts` + `services/*/src/metrics.ts` (custom metrics), 5 dashboards `infra/grafana/dashboards` (`scripts/gen-dashboards.mjs`), 7 alert rules + webhook `infra/grafana/provisioning/alerting` (`scripts/gen-alerts.mjs`), load tests `infra/k6`, proof: `docs/evidence/gate7-observability.md` |
| 5 | Polyglot persistence | `packages/db/src/schema.ts`, `packages/db/migrations/`, `packages/db/src/mongo.ts` |
| 6 | CDC publication | `packages/db/migrations/0001_cdc_publication.sql` |
| Custom data and map | | `data/park.config.json`, `data/map/park-map.svg` |
| 4 | Caching | `services/pass-svc/src/slots.ts` (atomic Redis counters), `services/dining-svc/src/orders.ts` (menu cache), `services/ride-svc/src/handlers.ts` (live waits), `services/bff/src/middleware.ts` (per-user response cache, `X-Cache`) |
| 2 | MFE + BFF | `services/bff/src/app.ts` (one BFF module per MFE, guest/ops deployments); MFEs `packages/mfe-{wait,pass,dining}` loaded by `apps/shell/src/shell/MfeBoundary.tsx` (flag + error boundary each), shared contract `packages/shell-sdk`; web runtime federation `apps/web-host` + `packages/config/rsbuild-mfe.mjs`, swap proof `docs/evidence/gate6-mfe-swap.md` |
| 1 | Cross-platform front end | `apps/shell` (Expo Router: web, iOS, Android from one codebase), responsive tabs/side rail `apps/shell/src/app/(tabs)/_layout.tsx`, `packages/ui`; proof: `pnpm --filter @parkpal/shell e2e` |
| 3 | BFF API protocol | REST `/api/v1` + OpenAPI (`services/bff/src/openapi.ts`, `/docs`), typed client `packages/api-client`, Socket.IO `services/bff/src/realtime.ts` |
| 6 | Event streaming + CDC | `infra/debezium/pg-connector.json`, `scripts/create-topics.mjs`, consumers in `services/*/src/index.ts`, `services/shared/src/consumer.ts` (dedupe, retries, DLQ), proof: `pnpm e2e:cdc` |
| Ops console | | `packages/mfe-ops` (KPIs, zone heatmap, alerts, ride pause/reopen, pass capacity, kitchen kanban), Ops BFF `services/bff/src/modules/ops.ts` |
| Other items | | Filled in as phases complete |
