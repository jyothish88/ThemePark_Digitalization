# ADR 004: One shared `@parkpal/db` package

Date: 2026-12-12 · Status: accepted

**Context.** The guide's layout has `scripts/seed.ts` but no home for the schema and models that ride-svc, pass-svc, dining-svc and notifier-svc all need.

**Decision.** `packages/db` holds the Postgres schema and migrations, the Mongo models, the migrate/reset CLIs and the seed. The custom world and its helpers (schema, crowd model, park-time conversion, placeholder map) live in the `data/` workspace package `@parkpal/park-data`.

**Consequences.** One schema definition for every service. Each service still owns its own tables by convention: only pass-svc writes reservations, only dining-svc writes orders.

**Dev note.** Debezium connects as the Postgres superuser locally. A dedicated replication role with least privilege is the production setting (Phase 9 deployment notes).
