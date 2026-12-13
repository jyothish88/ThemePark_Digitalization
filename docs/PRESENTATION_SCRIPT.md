# ParkPal: presentation and demo script

**Running time:** about 20 minutes, plus questions.
- Talk, with slides: about 13 minutes.
- Live demo: about 5 minutes, placed in the middle.
- AI tooling: about 2 minutes, at the end.

**What you need open:**
- Your own talk slides.
- The deck in Canva: https://www.canva.com/d/rL0A-q2UAHzpMRk
- The repo on GitHub.
- The demo windows set up as in `docs/DEMO_SCRIPT.md` → "Before the audience arrives".

**How to read this script:**
- **Say** is what to say. Use your own words; the numbers are real.
- **Show** is what's on screen.
- **Why it matters** is the line to land with judges.

| # | Section | Time | Requirement |
|---|---|---|---|
| 1 | Problem statement | 1:00 | — |
| 2 | Proposed solution | 1:00 | — |
| 3 | Design strategy | 1:30 | — |
| 4 | Architecture breakdown + workflow walkthrough | 2:30 | 1–6 |
| 5 | Core technologies and tools | 1:00 | — |
| 6 | **Live demo** | 5:00 | 1–8 |
| 7 | Technical functionality and how each component works | 2:00 | 1–6 |
| 8 | Code review and security | 1:30 | 7 |
| 9 | Evaluation metrics and monitoring | 1:30 | 8 |
| 10 | Deployment, auto-scaling and traffic handling | 1:30 | 9 |
| 11 | Legacy on-premise integration | 1:30 | 10 |
| 12 | AI tools, agents and plugins for development and testing | 2:00 | — |
| 13 | Close | 0:30 | — |

---

## 1. Problem statement (1:00)

**Show:** a photo or illustration of a long, hot queue.

**Say:**
> "A family at a theme park spends hours standing in line: for a coaster, then again at the lunch counter. They miss the parade, they find out a ride closed for rain only when they reach it, and their youngest is too short for half the rides they queued for.
>
> The park has a matching problem. Everyone arrives at opening, everyone eats at 1 pm, and the gates run on an old Java turnstile server that can't scale.
>
> So we need three things. First, live wait times. Second, a virtual queue, so a family books a return time instead of standing in line. Third, food ordered ahead with a ping when the tray is ready. All of it on phones and the web, fast during the opening rush, and safe for the old systems the park already runs."

**Why it matters:** this frames every technical choice that follows as an answer to a guest pain or a park constraint.

---

## 2. Proposed solution: ParkPal (1:00)

**Show:** Canva slide 1, then the app's Explore screen (map plus wait badges).

**Say:**
> "ParkPal is one app for Android, iOS and the web, with four things in it.
> - **Explore:** a custom park map with live waits that update by themselves, and a filter that hides rides your family can't take, based on each child's height.
> - **Virtual passes:** pick a ride and a 30-minute return window, get a QR pass, and get reminded when your window opens. If rain pauses the ride, your pass is extended and you're told.
> - **Dining:** order from nine cafés, then track the order through Placed, Cooking and Ready. You're told the moment your tray is waiting.
> - **Ops console:** park staff see the crowd heatmap, pause and reopen rides, manage pass capacity, and the kitchen runs a live order board."

**Say (scope):**
> "Everything you'll see runs on our own data: a custom park with 24 rides in 5 zones, a hand-drawn SVG map, and 9 cafés with full menus. A simulator generates realistic crowds, with the opening rush, the lunch dip and the afternoon peak."

---

## 3. Design strategy (1:30)

**Show:** the requirement-to-design table below, or `docs/diagrams/01-system-architecture.md`.

**Say:**
> "Four principles drove the design."

1. **Built for guests, staff and gates separately.**
   - Guests and staff get different front ends and different BFFs.
   - Each audience gets only the API it needs: the guest BFF doesn't even have ops routes.
2. **Independent micro frontends.**
   - Waits, Passes, Dining and Ops are separate micro frontends.
   - Each is built, deployed and can fail on its own; one going down never blanks the app.
3. **Event-driven by default.**
   - Every state change is an event: a ride pausing, a pass window opening, an order becoming ready.
   - Postgres changes are captured with CDC, so the database is the single source of truth and nothing is double-written.
4. **The right store for each kind of data, with a cache in front.**
   - Postgres for money-like data that must never oversell.
   - MongoDB for menus and time series.
   - Redis for anything read thousands of times a second.

**Say (decisions):**
> "Every significant decision is written down as an ADR in `docs/adr`: for example, why we used Drizzle instead of Prisma, and why CDC carries the full before and after row."

---

## 4. Architecture breakdown and workflow walkthrough (2:30)

**Show:** Canva slide 2 (Architecture at a glance), then `docs/diagrams/03-cdc-flow.md`.

**Say, layer by layer:**
- **Experience layer.**
  - The Expo / React Native app is one codebase for Android, iOS and the web.
  - A second web runtime, the web host, loads four micro frontends at runtime with Module Federation 2 from a manifest. A team can redeploy Dining without rebuilding anything else.
- **BFF layer.**
  - The guest BFF and the ops BFF are REST with an OpenAPI 3 contract (25 paths), plus Socket.IO for live push.
  - The BFFs handle sign-in (JWT plus role checks), rate limits, response caching, and stitching data from several services into one screen-shaped response.
- **Domain services, each owning its data:**
  - `ride-svc`: rides and live waits.
  - `pass-svc`: slots, bookings and the scheduler that calls guests back.
  - `dining-svc`: menus and orders.
  - `notifier-svc`: push and in-app notifications.
  - `simulator`: generates crowd data.
- **Data layer:** PostgreSQL, MongoDB (replica set) and Redis.
- **Streaming layer:**
  - Redpanda (Kafka-compatible) with 12 topics, each with a dead-letter topic.
  - Debezium reads Postgres's write-ahead log.
- **Observability:** OpenTelemetry → Prometheus, Loki and Tempo → Grafana with alert rules.

**Walk through one workflow: "Sky Drop pauses for a fault"**
> 1. "A staff member taps **Pause** in the ops console.
> 2. The ops BFF checks the staff role and calls `ride-svc`, which writes one row to Postgres. That's the only write.
> 3. Debezium sees the change in the write-ahead log and publishes it to the `pg.public.rides` topic.
> 4. Three consumers react independently. The guest BFF pushes `ride.status` over the socket to everyone viewing that ride. `pass-svc` extends affected passes. `notifier-svc` tells pass holders.
> 5. End to end, from tap to the guest's screen, it takes about **0.8 seconds**. We measured it."

**Second workflow, in one breath:**
> "Food works the same way. The kitchen marks an order Ready, CDC on `orders` fires, and the guest's tracker flips in about half a second, with a notification saying which window to collect from."

---

## 5. Core technologies and tools (1:00)

**Show:** this table.

| Layer | Technology |
|---|---|
| Front end | Expo 58 / React Native 0.88, Expo Router, React Native Web, react-native-svg map |
| Micro frontends | Module Federation 2 (`@module-federation/enhanced`) with Rsbuild; runtime manifest |
| BFF and services | Node.js + TypeScript, Express 5, Zod validation, OpenAPI 3, Socket.IO 4 (Redis adapter) |
| Relational | PostgreSQL with Drizzle ORM and migrations |
| NoSQL | MongoDB replica set with Mongoose; time-series collections |
| Cache | Redis (ioredis): response cache, cache-aside, atomic counters, rate limits, idempotency |
| Streaming + CDC | Redpanda (Kafka API), Debezium Postgres connector, kafkajs |
| Observability | OpenTelemetry, Prometheus, Loki, Tempo, Grafana (dashboards + alerting) |
| Testing | Vitest (17 test suites), Playwright end-to-end, axe-core accessibility, k6 load tests |
| Security | CodeRabbit, CodeQL, Semgrep (with our own rule), Gitleaks, Trivy, OWASP ZAP, Dependabot, pnpm audit |
| Build | pnpm workspaces + Turborepo monorepo, Docker Compose, Helm |

**Say:**
> "One language, TypeScript, from the phone to the database, and one monorepo. Shared contracts live in one package: the event schemas the services publish are the same types the app receives."

---

## 6. Live demo (5:00)

Follow **`docs/DEMO_SCRIPT.md` → "On stage"**, step by step. Summary of the beats:

| Time | Beat | Requirement shown |
|---|---|---|
| 0:00 | Phone and web side by side, same app | 1 |
| 0:20 | Family heights → **Everyone can ride** filter | product |
| 0:40 | Book a virtual pass on the phone | 3, 4 |
| 1:00 | The ops console (a separate micro frontend) shows the pass count drop | 2 |
| 1:20 | Staff pause Sky Drop → guest screens update in under 1 s | 6 |
| 1:50 | Order lunch; menu served from cache | 4, 5 |
| 2:10 | Kitchen: **Start cooking** → **Mark ready** → guest is notified live | 6 |
| 2:30 | Rain storm → water rides pause, pass holders notified | 6 |
| 2:50 | Grafana: traffic, p95, cache hits, Kafka lag | 8 |
| 3:20 | Stop ride-svc → alert fires in ~70 s | 8 |
| 3:40 | GitHub PR: CodeRabbit + Semgrep/CodeQL catch the planted bug | 7 |

(The demo script's last two beats, the scaling and legacy slides, are covered in sections 10 and 11 below.)

**If the live demo fails:** say "here's the same run recorded earlier" and play the fallback video. Don't debug on stage.

---

## 7. Technical functionality and how each component works (2:00)

**Say, as a quick tour; one or two sentences each:**

- **Requirement 1, cross-platform.**
  - Every screen is written once in React Native. Metro bundles it for Android and iOS, and React Native Web renders it in the browser.
  - The layout adapts: bottom tabs on phones, a side rail on wide screens.
  - The verification script builds the Android and iOS bundles from the same source on every run.
- **Requirement 2, micro frontends + BFF.**
  - Four MFE packages, each exposing its screens.
  - On the web, the host fetches `mfe-manifest.json` at start-up and loads the remotes from their own servers. On mobile they're bundled.
  - The micro frontends never import each other; they talk through deep links and a small shell event bus.
  - Each audience gets its own BFF.
- **Requirement 3, the API.**
  - REST with a published OpenAPI contract and Swagger UI.
  - Every input is validated with Zod at the boundary.
  - Errors are always `{code, message, traceId}`, so a support ticket can be traced straight into Grafana.
  - POSTs that create bookings or orders need an `Idempotency-Key`, so a retried tap never books twice.
- **Requirement 4, caching** (three patterns):
  - A BFF response cache: home screen MISS 9 ms → HIT 3 ms, header `X-Cache`.
  - Cache-aside for menus: 99.9% hit rate under load.
  - Redis as the live store for waits and pass seats. The atomic `DECR` counter is what makes overselling impossible.
- **Requirement 5, polyglot persistence.**
  - **Postgres** holds tickets, reservations, orders and payments, with constraints and transactions.
  - **MongoDB** holds menus as documents and footfall and wait history as time-series collections: 35k documents per series for 30 days of history.
  - **Redis** holds hot data.
- **Requirement 6, streaming + CDC.**
  - The simulator publishes footfall to Kafka. `ride-svc` turns it into wait times and publishes `waits.updated`.
  - Debezium publishes every change to rides, reservations and orders.
  - Consumers deduplicate, commit only after success, retry with backoff, and park poison messages in a `.dlq` topic.
  - The pass scheduler sends "your window opens in 10 minutes".

**Show while talking:** Redpanda Console (http://localhost:8080) → the `pg.public.rides` topic → a message with `before` and `after`.

---

## 8. Code review and security implementation (1:30)

**Show:** the GitHub PR `demo/pr-review` with CodeRabbit comments, then the Security tab.

**Say:**
> "Security is automated on every pull request, in layers."

| Layer | What runs | What it catches |
|---|---|---|
| AI code review | **CodeRabbit**, strict profile, with rules per folder in `.coderabbit.yaml` | Missing validation, missing auth, cross-MFE imports, logic issues |
| Static analysis | **CodeQL** (security-extended), **Semgrep** with OWASP packs **plus our own rule** | Injection and taint flows; our rule flags request data reaching a Mongo query unvalidated |
| Secrets | **Gitleaks** | Committed keys or tokens |
| Dependencies | **Dependabot** (7-day cool-down), **pnpm audit**, **Trivy** | Known CVEs; packages must be a day old before install (supply-chain defence) |
| Running app | **OWASP ZAP** baseline scan | Missing headers, CSP gaps; all fixed |
| Quality | ESLint, TypeScript strict, tests | Bugs before merge |

**Say (the story):**
> "To prove it works, we planted a real NoSQL injection: the notifications endpoint trusted a filter sent by the client. Our Semgrep rule and the reviewers flagged it on the PR, and the fix validates ids instead. Both commits are in the history."

**Runtime security, in one breath:**
- Passwords hashed with argon2.
- Short-lived JWTs plus refresh tokens, with roles checked on every ops route.
- QR passes signed with HMAC, so they can't be forged.
- Rate limits against ticket bots: 5 logins a minute, 10 bookings and 10 orders a minute per user.
- Strict CSP, HSTS and a Permissions-Policy header on every response.
- Secrets only in `.env`, never committed.
- Accessibility (WCAG 2.1 AA) checked with axe on 12 screens.

---

## 9. Evaluation metrics and monitoring (1:30)

**Show:** Grafana → "2 · API golden signals", then "3 · Kafka & CDC", then Alerting.

**Say:**
> "We measure ParkPal the way you'd run it in production: golden signals per service, plus business metrics."

| Kind | Metric | Result |
|---|---|---|
| Latency | p95 per route | Home 10.6 ms, booking 31 ms under 200 virtual guests |
| Errors | 5xx rate | 0.00% in the opening-rush load test |
| Traffic | req/s | Guest BFF peak ~126 req/s on one laptop |
| Cache | Hit ratio | Home 63–69%, menu 99.9% |
| Streaming | Consumer lag, dead letters | Max lag 0 |
| Real-time | Event to screen | Ride pause 0.8 s, order status 0.5 s |
| Business | Bookings, orders, places left, waits per ride | Live on dashboard 5 |
| Correctness | Automated checks | 38/38 in `scripts/verify-all.mjs` |

**Monitoring setup:**
- Every service exports traces, metrics and logs through OpenTelemetry.
- Logs carry the trace id, so in Grafana you can jump from an error log straight to the exact request trace across BFF → service → database, and back.
- There are 5 dashboards and 7 alert rules: service down, p95 above 500 ms, 5xx above 2%, Kafka lag above 1000, Debezium down, Redis down, and pass windows sold out.
- Alerts go to a webhook (Slack, Teams or PagerDuty in production).

**Say:**
> "In the demo you saw a stopped service raise an alert in about 70 seconds."

---

## 10. Deployment strategy, auto-scaling and traffic handling (1:30)

**Show:** Canva slides 3–7; mention the Helm chart in `infra/k8s/helm/parkpal/`.

**Say:**
> "Theme-park traffic is predictable, and very spiky: everyone arrives at opening and everyone eats at 1 pm. So we don't wait for CPU to rise; we scale **before** the rush."

- **Delivery:**
  - Each PR passes CI and the security scans, then produces a signed image (cosign).
  - Argo CD deploys it through GitOps to Kubernetes in two regions.
  - The web build and micro frontends go to a CDN; mobile ships through EAS Build, with over-the-air EAS Update channels.
- **Scaling, with three triggers:**
  - **Scheduled pre-scale** (KEDA cron) at 08:30 and 12:30: the guest BFF goes to 20 pods before the gates open.
  - **HPA** on CPU and requests per pod: guest BFF 4 → 40 pods.
  - **KEDA on Kafka lag** for consumers: 2 → 24 pods.
  - Karpenter adds nodes as needed.
- **Maximum load:**
  - Atomic Redis seat counters.
  - Caching.
  - Load shedding with `429` + `Retry-After`.
  - Graceful degradation (serve the last cached waits with a `degraded` flag).
  - Kafka to level out bursts.
  - Socket.IO fan-out across pods through the Redis adapter.
  - Disruption budgets and zero-downtime rolling updates.
- **Multi-region:**
  - Active-active; each park's writes go to its home region.
  - Postgres streams to a promotable replica in the other region, so at most about a minute of data is at risk.
  - Mongo spans 3 zones; Kafka is mirrored with MirrorMaker 2.
- **Targets:** 50k concurrent guests per park, 2k bookings/s at opening, p95 under 300 ms, 99.95% availability.

**Say:**
> "On one laptop a single guest-BFF process handled about 126 req/s at a 2 ms median. 2k req/s is therefore about 16–20 pods, which is inside our autoscaling range."

---

## 11. Integrating with on-premise legacy systems (1:30)

**Show:** Canva slides 8–12 and `docs/diagrams/05-legacy-integration.md`.

**Say:**
> "The park's gates run on an on-premise Java turnstile server: SOAP and XML, fixed capacity, no autoscaling and no AI. Our rule is that guest traffic never reaches it directly, and the gates keep working even if the network fails."

- **Anti-corruption layer:**
  - A cloud `turnstile-adapter` connects over a site-to-site VPN with mutual TLS.
  - It translates legacy XML into our contracts, so legacy concepts never leak into ParkPal.
- **Gate tap, step by step:**
  1. The wristband taps.
  2. The legacy server makes a SOAP call to the adapter.
  3. The adapter checks a Redis allow-list in under 5 ms. That list is kept fresh by the same Postgres CDC stream.
  4. The adapter answers allow or deny.
  5. The entry event is published to Kafka asynchronously.
- **Protection for the old system:** rate limits and bulkheads, a circuit breaker with a 300 ms timeout, retries with jitter, request coalescing, and an outbox / log polling so we never change legacy code.
- **Offline mode:** if the link drops, gates validate against a local allow-list and reconcile later.
- **Modernisation path (strangler fig):**
  - **Now:** the adapter sits in front.
  - **Next:** new gates call the adapter directly.
  - **Later:** retire the legacy server.

**Say:**
> "The AI features, such as crowd forecasting, live in the cloud and read the event stream. The legacy system gets modern capabilities without anyone touching its code."

---

## 12. Using AI tools, agents and plugins for development and testing (2:00)

**Show:** the repo's `AGENT_BUILD_PROMPT.md`, `PROGRESS.md` with its gates, the `docs/evidence/` folder, and a CodeRabbit comment.

**Say:**
> "We built ParkPal with AI agents, but with a human in charge at every gate."

- **A coding agent as a pair programmer: Claude Code.**
  - We wrote a build specification (`AGENT_BUILD_PROMPT.md`) that splits the work into phases, each with an exit gate.
  - The agent implemented each phase, ran the tests, and recorded the evidence in `PROGRESS.md` and `docs/evidence/`.
  - It stopped at every gate for our review before committing: one branch per phase, each merged only after its gate passed.
- **The agent tested its own work, end to end:**
  - It drove a real browser to click through the app.
  - It ran Playwright smoke and accessibility tests and k6 load tests.
  - It wrote `scripts/verify-all.mjs`, which checks requirements 1–8 against the live stack (38 checks).
- **Real bugs were found through testing:**
  - On phones, booking crashed because the React Native engine has no `crypto.randomUUID`. It was diagnosed from the device logs and fixed in the shared API client, with a test.
  - A sped-up simulator clock ran the park into the night, so every wait showed 0. The clock now skips the closed hours.
  - Back from the booking screen at the pass limit led nowhere. It now offers **My passes**.
- **AI reviewers and scanners on every PR:** CodeRabbit gives an AI code review with our own rules per folder, alongside CodeQL and Semgrep, as shown in section 8.
- **Plugins and connectors:**
  - The agent used connectors to build the slide deck in **Canva**.
  - It used a built-in browser for UI checks, and Docker-based scanners (ZAP, Semgrep) for security evidence.
- **Guardrails we kept:**
  - Secrets were never shown to or committed by the agent.
  - Downloads and pushes needed our approval.
  - The agent wasn't allowed to skip a failing check: it had to fix the cause.

**Say:**
> "AI made us faster, but the gates, tests and evidence are what make the result trustworthy."

(Optional, if Phase 10 is built: "And inside the product, a 'Plan my day' agent uses Claude with tools such as `getWaits`, `getSlots` and `reservePass`. It proposes a plan and books only after the guest confirms.")

---

## 13. Close (0:30)

**Show:** Canva slide 13.

**Say:**
> "ParkPal is one codebase on Android, iOS and the web. It's a real-time park built on CDC and Kafka, measured and alerting, scanned on every change, ready to scale for the opening rush, and safe for the systems the park already runs. Thank you. Happy to take questions."

---

## Likely questions and short answers

| Question | Answer |
|---|---|
| Why not GraphQL? | Our screens map cleanly to BFF endpoints. REST + OpenAPI gives typed clients, HTTP caching and simple rate limits; the BFF already does the aggregation GraphQL would. |
| Why CDC rather than publishing events from the service? | No dual writes. If the DB commit succeeds the event exists, and if it fails it doesn't; the outbox problem solves itself. |
| How do you stop overselling passes? | An atomic Redis counter per slot reserves seats before the Postgres write, and idempotency keys stop a retried tap booking twice. |
| What if Redis goes down? | The BFF reports not ready and requests that need Redis are refused rather than run unprotected, while the "Redis unreachable" alert fires. In production Redis runs with a replica per region. |
| What if Kafka lags? | Lag is a scaling signal (KEDA) and an alert. Push is best-effort: screens also refresh on focus, so a guest never sees stale data for long. |
| How do you stop ticket bots? | Rate limits per IP and per user, a pass cap per ticket (3), HMAC-signed QR codes, and a WAF at the edge in production. |
| Is payment real? | Stripe integration is built behind keys; without them, orders are pay-at-pickup. Card entry needs a development build on mobile. |
| How long does setup take? | `pnpm setup` then `pnpm stack`; the README lists every step for Windows + Docker Desktop. |
