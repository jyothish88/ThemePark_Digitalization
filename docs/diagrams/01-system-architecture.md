# System architecture

```mermaid
flowchart LR
  subgraph Clients
    A[Expo app<br/>Android · iOS · Web]
    W[Web host :3300<br/>Module Federation]
  end
  subgraph MFEs[Micro frontends]
    M1[mfe_wait]:::mfe
    M2[mfe_pass]:::mfe
    M3[mfe_dining]:::mfe
    M4[mfe_ops]:::mfe
  end
  W -. runtime manifest .-> M1 & M2 & M3 & M4
  A -->|bundled packages| M1 & M2 & M3

  subgraph BFF[BFF layer]
    G[Guest BFF :4000<br/>REST + OpenAPI · Socket.IO]
    O[Ops BFF :4001<br/>staff · kitchen roles]
  end
  A & W -->|JWT| G
  W -->|JWT| O

  subgraph Services[Domain services]
    R[ride-svc]
    P[pass-svc]
    D[dining-svc]
    N[notifier-svc]
    S[simulator]
  end
  G & O --> R & P & D
  G & O --> N

  subgraph Data
    PG[(PostgreSQL<br/>rides · passes · orders)]
    MG[(MongoDB<br/>menus · time series · notifications)]
    RD[(Redis<br/>cache · live waits · counters)]
  end
  R & P & D --> PG
  D & N & R --> MG
  G & R & P & D --> RD

  subgraph Streaming
    K{{Redpanda / Kafka}}
    DZ[Debezium CDC]
  end
  PG -- WAL --> DZ --> K
  S -- footfall.raw --> K
  K --> R & P & N & G & O

  subgraph Observability
    OT[OTel collector] --> PR[Prometheus] & LK[Loki] & TP[Tempo] --> GF[Grafana + alerts]
  end
  G & O & R & P & D & N -. OTLP .-> OT

  classDef mfe fill:#eef,stroke:#88a
```

| Requirement | Where it is in the picture |
|---|---|
| 1 Cross-platform | Expo app: one codebase for Android, iOS and web |
| 2 MFE + BFF | Four MFEs; one BFF per audience (guest, ops) |
| 3 API protocol | REST + OpenAPI 3, Socket.IO for push |
| 4 Caching | Redis: BFF response cache, menu cache-aside, live waits |
| 5 Polyglot | PostgreSQL + MongoDB + Redis |
| 6 Streaming + CDC | Debezium → Kafka → services and BFF sockets |
| 8 Observability | OTel → Prometheus, Loki, Tempo → Grafana alerts |
