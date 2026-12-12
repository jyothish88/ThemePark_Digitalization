# Verification report

Run 2026-12-12T23:25:38.754Z · 38/38 checks passed · with lint/typecheck/tests · with alert test

## 1. Cross-platform front end
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | Web build of the Expo app is served | http://localhost:8081 returns the React Native Web app |
| ✅ PASS | Same codebase bundles for android | android bundle 8.2 MB built in 0.4s from apps/shell |
| ✅ PASS | Same codebase bundles for ios | ios bundle 8.3 MB built in 0.3s from apps/shell |
| ✅ PASS | Web host (second web runtime) is served | http://localhost:3300 |

## 2. MFE + BFF architecture
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | Four micro frontends are built and served on their own | mfe_wait:3101 (1 exposed modules), mfe_pass:3102 (1 exposed modules), mfe_dining:3103 (1 exposed modules), mfe_ops:3104 (1 exposed modules) |
| ✅ PASS | Host loads remotes from a runtime manifest (swappable without a host rebuild) | mfe_wait → http://localhost:3101/mf-manifest.json; mfe_pass → http://localhost:3102/mf-manifest.json; mfe_dining → http://localhost:3103/mf-manifest.json; mfe_ops → http://localhost:3104/mf-manifest.json |
| ✅ PASS | Two BFF deployments: guest (:4000) and ops (:4001) | ops routes exist only on the ops BFF |
| ✅ PASS | BFF enforces roles: guest token refused by ops BFF | guest → 403, no token → 401 |

## 3. BFF API protocol (REST + OpenAPI + Socket.IO)
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | OpenAPI 3 contract published | 25 paths, OpenAPI 3.0.3; browse http://localhost:4000/docs |
| ✅ PASS | REST: /me and /explore/home return typed JSON | user "Priya Sharma", home keys: rides, weather, degraded, generatedAt |
| ✅ PASS | REST: invalid input → 400 with {code, message, traceId} | VALIDATION_ERROR: "Invalid request" |
| ✅ PASS | REST: book a virtual pass end to end | booked Crystal Maze 03:30Z, pass 048ec1eb… |
| ✅ PASS | Socket.IO real-time channel accepts the JWT | ws://localhost:4000/rt |

## 4. Caching
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | BFF response cache: 2nd /explore/home is a Redis HIT | MISS 31 ms → HIT 9 ms |
| ✅ PASS | Menu cache-aside in dining-svc (Mongo → Redis) | canyon-grill: 7 ms then 6 ms; 1 menu keys in Redis |
| ✅ PASS | Live waits and pass counters held in Redis | 24 live wait keys (thunder-loop: 50 min), 3974 keys total |

## 5. Polyglot persistence
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | PostgreSQL (relational): transactional data | rides 24, users 53, tickets 51, pass_slots 576, reservations 2, orders 2 |
| ✅ PASS | MongoDB (NoSQL documents): menus, time series, notifications | footfall 35856, menus 9, notifications 2, ride_status_history 124, system.buckets.footfall 744, system.buckets.wait_history 744, system.views 2, wait_history 35856 |
| ✅ PASS | Redis (key-value): caches, counters, rate limits | done:* 3931, sess:* 11, rl:* 2, wait:* 24, cache:* 2, menu:* 1, slot:* 2, lock:* 1 |

## 6. Event streaming + CDC
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | Debezium CDC connector running | parkpal-pg RUNNING (Postgres WAL → Kafka) |
| ✅ PASS | Kafka topics and consumer groups | 12 topics (footfall.raw, footfall.raw.dlq, notifications.out, notifications.out.dlq, pg.public.orders, pg.public.orders.dlq, pg.public.reservations, pg.public.reservations.dlq, pg.public.rides, pg.public.rides.dlq, waits.updated, waits.updated.dlq); groups: bff-guest-rt, bff-ops-rt, notifier-svc, parkpal-connect, pass-svc, ride-svc |
| ✅ PASS | Real-time stream: wait updates pushed to the app | wait.updated for canyon-runner after 1154 ms (simulator → Kafka → ride-svc → BFF → socket) |
| ✅ PASS | CDC push: staff pauses a ride → guest sees it live | PATCH → Postgres → Debezium → Kafka → BFF → socket in 845 ms; reopened the same way |
| ✅ PASS | Order lifecycle push: kitchen moves an order → guest tracker updates | Paneer tikka wrap at Canyon Grill: PREPARING in 967 ms, READY in 497 ms |

## 7. Code review + security scans
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | Automated review and scan workflows configured | CodeRabbit + security.yml jobs: codeql, semgrep, gitleaks, trivy, audit; Dependabot; project Semgrep rule |
| ✅ PASS | Dependency audit: no high or critical advisories | pnpm audit --audit-level high passes |
| ✅ PASS | Live security headers on the API | CSP "default-src 'none';frame-ancestors 'none';form-action 'none';base-uri 'none'", HSTS, nosniff, Permissions-Policy |
| ✅ PASS | Security evidence from scans on file | ZAP reports, planted-vulnerability finding, Semgrep results in docs/evidence/ |
| ✅ PASS | pnpm lint | passed in 3s |
| ✅ PASS | pnpm typecheck | passed in 2s |
| ✅ PASS | pnpm test | passed in 2s |

## 8. Observability + alerting
| Result | Check | Evidence |
|---|---|---|
| ✅ PASS | Metrics: every service reports to Prometheus | bff-guest, bff-ops, dining-svc, notifier-svc, pass-svc, ride-svc, simulator |
| ✅ PASS | Metrics: request rate, p95 latency, consumer lag | 0.5 req/s, guest BFF p95 52 ms, max lag 0 |
| ✅ PASS | Logs: structured logs in Loki carry trace ids | 20 recent bff-guest lines with trace_id |
| ✅ PASS | Traces: the same trace is in Tempo (trace ↔ logs correlation) | trace 9bc127053624d32424897b13e3308aa9 has 27 spans |
| ✅ PASS | Grafana: 5 dashboards, 7 alert rules, webhook contact point | 1 · Park opening traffic \| 2 · API golden signals \| 3 · Kafka & CDC \| 4 · Cache \| 5 · Business; contact point parkpal-webhook (webhook) |
| ✅ PASS | Alert rules evaluating | Service stopped reporting: inactive; p95 latency above 500 ms: inactive; 5xx rate above 2%: inactive; Kafka consumer lag above 1000: inactive; Debezium connector down: inactive; Redis unreachable: inactive; Virtual-pass windows sold out: inactive |
| ✅ PASS | Alert fires when a service goes down | ride-svc stopped → "Service stopped reporting" Alerting after 76s; ride-svc restarted |
