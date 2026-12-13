# Deployment and scaling (requirement 9)

## Delivery
```mermaid
flowchart LR
  Dev[PR] --> CI[GitHub Actions<br/>lint · test · CodeQL · Semgrep · Trivy]
  CI --> IMG[Signed images<br/>cosign → registry]
  IMG --> GIT[Helm values repo]
  GIT --> ARGO[Argo CD GitOps]
  ARGO --> K1[Cluster region A] & K2[Cluster region B]
  CI --> CDN[Web + MFE remotes<br/>→ CDN]
  CI --> EAS[EAS Build / Update<br/>Android · iOS channels]
```

## Multi-region, active-active
```mermaid
flowchart TB
  U[Guests] --> DNS[GeoDNS / anycast + CDN + WAF]
  DNS --> LA & LB
  subgraph LA[Region A · home of Park 1]
    direction TB
    IA[Ingress] --> BA[BFF pods · HPA] --> SA[Services · KEDA]
    SA --> PGA[(Postgres primary)]
    SA --> MGA[(Mongo RS · 3 zones)]
    SA --> RDA[(Redis + replica)]
    SA --> KA{{Kafka 3 brokers}}
  end
  subgraph LB[Region B · home of Park 2]
    direction TB
    IB[Ingress] --> BB[BFF pods · HPA] --> SB[Services · KEDA]
    SB --> PGB[(Postgres replica<br/>promotable)]
    SB --> MGB[(Mongo RS)]
    SB --> RDB[(Redis)]
    SB --> KB{{Kafka}}
  end
  PGA -. streaming replication, RPO < 1 min .-> PGB
  KA <-. MirrorMaker 2 .-> KB
```

## Peak-hour scaling
```mermaid
flowchart LR
  C[KEDA cron<br/>08:30 opening · 12:30 lunch] -->|pre-scale| BFF
  H[HPA: CPU 60% · RPS per pod] --> BFF[Guest BFF 4 → 40 pods]
  L[KEDA: Kafka lag > 200 per partition] --> CON[Consumers 2 → 24 pods]
  BFF & CON --> N[Karpenter / cluster autoscaler adds nodes]
```

## Handling maximum load
| Technique | Where |
|---|---|
| Atomic Redis counters for pass seats, no DB lock at the hot path | pass-svc |
| Response cache + cache-aside (home 63–69% hit, menu 99.9%) | BFF, dining-svc |
| Load shedding: 429 with `Retry-After`; per-user and per-IP rate limits | BFF |
| Graceful degradation: serve last cached waits, `degraded: true` flag | BFF explore |
| Queue-based load levelling for bursts (accept → Kafka → process) | bookings, orders |
| Socket.IO fan-out across pods via Redis adapter | BFF |
| Static map and MFE bundles on CDN | web |
| PodDisruptionBudget, readiness probes, rolling updates | every deployment |

## Targets and evidence
| Target | Basis |
|---|---|
| 50k concurrent guests per park, 2k booking req/s at opening | sizing target |
| p95 < 300 ms | k6 (1 laptop): opening rush 200 users, 25,215 requests, 0 failures, home p95 10.6 ms, booking p95 31 ms |
| 99.95% availability | multi-zone, active-active stateless tiers, promotable replicas |

Per pod the guest BFF served ~126 req/s on a laptop with 2 ms median. 2k req/s therefore needs about 16–20 pods with headroom, which the HPA range covers.

Helm charts with HPA, KEDA and PDB: `infra/k8s/helm/parkpal/`.
