# ADR 005: Integration tests use the Compose infrastructure, not Testcontainers

Date: 2026-12-12 · Status: accepted

**Context.** The guide suggests Testcontainers. On this Windows machine Docker Desktop runs with limited memory, and starting a fresh PostgreSQL, MongoDB replica set and Redis per test file adds minutes and fails when memory is tight.

**Decision.** `*.int.test.ts` files run against the already-running Compose services, with full isolation:
- each service suite creates its own Postgres and Mongo database (`parkpal_test_<service>`), dropped and migrated from scratch on every run (`freshTestDatabases`);
- each suite uses its own Redis database index (12–15) and flushes it first;
- dev data in `parkpal` is never touched.

`pnpm test` runs unit tests only (no infrastructure needed, so CI stays fast). `pnpm test:int` runs the integration suites one package at a time.

**Consequences.** Requires `pnpm infra:up`. CI will need the same services as GitHub Actions service containers (Phase 8).
