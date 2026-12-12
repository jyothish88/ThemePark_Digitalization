# ADR 007: Debezium sends the full change envelope (no unwrap SMT)

Date: 2026-12-12 · Status: accepted

**Context.** The guide (C5) and the Phase 4 prompt ask for `ExtractNewRecordState` so consumers get flat rows. Every consumer we have reacts to a *transition*: OPEN→PAUSED (pass moves, alerts), BOOKED→CALLED and a changed `slot_id` (notifications), →READY (tray ready). The unwrapped event carries only the new row, so a consumer could not tell "paused now" from "was already paused and something else changed".

**Decision.**
- Keep Debezium's envelope: `before`, `after`, `op`, `source` (with `lsn`). `REPLICA IDENTITY FULL` (migration 0001) fills `before`.
- JSON converters with `schemas.enable=false`, so the value is the envelope itself.
- `snapshot.mode=no_data`: history is seeded directly; consumers only need live changes.
- `tombstones.on.delete=false`; `message.key.columns` keys reservations by `ticket_id` (guide C5 key table). Rides and orders keep their primary key.
- The Postgres password is injected from `.env` by `pnpm cdc:register`; the committed JSON has placeholders.

**Consequences.** Messages are about twice the size, which is irrelevant at park scale. Consumers validate the envelope with the shared Zod schemas (`cdcEnvelope` in `@parkpal/contracts`).
