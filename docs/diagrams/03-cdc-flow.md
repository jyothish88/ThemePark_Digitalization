# CDC and real-time push

```mermaid
sequenceDiagram
  autonumber
  participant Staff as Ops console
  participant OB as Ops BFF
  participant RS as ride-svc
  participant PG as PostgreSQL
  participant DZ as Debezium
  participant K as Kafka (pg.public.rides)
  participant PS as pass-svc
  participant NS as notifier-svc
  participant GB as Guest BFF
  participant App as Guest app

  Staff->>OB: PATCH /ops/rides/sky-drop/status {PAUSED}
  OB->>RS: update status
  RS->>PG: UPDATE rides SET status='PAUSED'
  PG-->>DZ: WAL change (logical replication)
  DZ->>K: change event {before, after}
  par fan-out
    K->>GB: consumer bff-guest-rt
    GB->>App: Socket.IO ride.status (≈0.8 s end to end)
  and
    K->>PS: extend affected passes
    PS->>PG: UPDATE reservations
  and
    K->>NS: notify pass holders
    NS->>App: push + in-app notification
  end
```

- Consumers are idempotent (dedupe keys in Redis), commit only after success, retry with backoff and send poison messages to a `.dlq` topic.
- Measured: staff pause to guest screen in about 0.8 s; kitchen order status to guest in about 0.5 s (`docs/evidence/verify-report.md`).
