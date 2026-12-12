# ADR 002: Mongo replica set advertises localhost

Date: 2026-12-12 · Status: accepted (dev only)

**Context.** Time-series collections and change streams need a replica set. Services run on the host during development and connect with `directConnection=true`.

**Decision.** Initiate `rs0` with member `localhost:27017`.

**Consequences.** Containers that connect to Mongo must also use `directConnection=true` (`mongodb://mongo:27017/...&directConnection=true`). Revisit if services move into Compose.
