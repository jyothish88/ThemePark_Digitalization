# ADR 003: Drizzle ORM instead of Prisma

Date: 2026-12-12 · Status: accepted

**Context.** The guide allows Prisma or Drizzle. On 2026-12-12 the npm `latest` tag for `prisma` pointed at `8.0.0-rc.43` (a release candidate), and `@prisma/client` resolved to 7.10.1, so CLI and client didn't match.

**Decision.** Use the stable Drizzle releases (`drizzle-orm` 0.45.x, `drizzle-kit` 0.31.x) with `pg`. The schema lives in TypeScript (`packages/db/src/schema.ts`); `drizzle-kit generate` emits plain SQL migrations; hand-written SQL migrations cover what the ORM can't express (the Debezium publication, `REPLICA IDENTITY FULL`).

**Consequences.**
- Migrations are readable SQL, which suits the CDC setup and code review.
- Check constraints and the partial unique index are declared in the schema and appear in the generated SQL (guarded by `migrations.test.ts`).
- Drizzle 1.0 is in RC; revisit after it's released.
