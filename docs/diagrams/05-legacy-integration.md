# Legacy turnstile integration (requirement 10)

The park's gates run an on-premise **Java turnstile server** (SOAP / old REST, fixed capacity, no autoscaling, no AI). ParkPal never sends guest traffic to it directly.

## Components
```mermaid
flowchart LR
  subgraph OnPrem[On-premise park data centre]
    T[Turnstiles] --> J[Legacy Java turnstile server<br/>SOAP / XML]
    J --> JDB[(Legacy Oracle / DB2)]
    LA[Local allow-list cache<br/>offline mode]
    T -.-> LA
  end
  subgraph Cloud[ParkPal cloud]
    AD[turnstile-adapter<br/>anti-corruption layer]
    RD[(Redis: valid tickets<br/>+ wristbands)]
    K{{Kafka: entries topic}}
    PG[(Postgres tickets)]
    AI[AI / analytics<br/>reads events only]
  end
  J <-->|site-to-site VPN + mTLS<br/>rate limit · circuit breaker| AD
  AD --> RD
  PG -- CDC --> K -- ticket changes --> AD
  AD -->|entry events| K --> AI
  AD -. sync allow-list .-> LA
```

## Gate tap sequence
```mermaid
sequenceDiagram
  autonumber
  participant G as Turnstile
  participant J as Legacy Java server
  participant A as turnstile-adapter
  participant R as Redis allow-list
  participant K as Kafka

  G->>J: wristband tap (XML)
  J->>A: ValidateTicket SOAP (mTLS)
  A->>A: translate XML → ParkPal contract
  A->>R: is wristband valid today?
  R-->>A: yes / no (< 5 ms)
  A-->>J: allow / deny (SOAP)
  J-->>G: open gate
  A--)K: entries event (async, outbox)
  Note over J,A: Link down → gates use the local allow-list,<br/>entries are queued and reconciled later
```

## Protecting the legacy system
| Pattern | Purpose |
|---|---|
| Anti-corruption layer (adapter) | Legacy XML and IDs never leak into ParkPal contracts |
| Rate limit + bulkhead | Legacy server sees a fixed, safe request rate |
| Circuit breaker, 300 ms timeout, retry with jitter | Failures don't cascade either way |
| Request coalescing + Redis allow-list | Validation is served from the cloud cache, not the legacy DB |
| CDC-fed cache | Ticket changes in Postgres reach the allow-list in seconds |
| Outbox / log polling | Entry events flow out of legacy without changing its code |
| Offline mode | Gates keep working on a local allow-list if the VPN drops |

## Modernisation path (strangler fig)
1. **Now:** adapter in front; legacy owns the gates.
2. **Next:** new gates call the adapter directly; legacy only for old hardware.
3. **Later:** retire the legacy server; AI features (crowd forecasting, "plan my day") stay in the cloud and read the event stream, never touching legacy code.
