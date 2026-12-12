# ParkPal Build Progress

Source of truth: `ARCHITECTURE_AND_IMPLEMENTATION_GUIDE.md` · Prompt: `AGENT_BUILD_PROMPT.md`

## Phase checklist
- [x] Phase 0 Foundation (CI-on-PR check pending a GitHub repo)
- [ ] Phase 1 Data and custom world
- [ ] Phase 2 Domain services
- [ ] Phase 3 BFF
- [ ] Phase 4 Streaming and CDC
- [ ] Phase 5 Front end
- [ ] Phase 6 Web runtime MFE + Ops
- [ ] Phase 7 Observability and load
- [ ] Phase 8 Hardening
- [ ] Phase 9 Presentation assets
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
Phase 1, first task: `data/schema.ts` and `data/park.config.json` (custom world).
