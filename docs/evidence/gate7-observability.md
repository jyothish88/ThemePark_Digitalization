# Gate 7: observability and alerting

## Service down → alert in under 2 minutes: PASS
- 18:53:02Z: `ride-svc` stopped (process killed).
- +57 s: the "Service stopped reporting" rule went Pending; +76 s: Alerting.
- 18:54:27Z (+85 s): the webhook received it. Output of `node scripts/alert-sink.mjs`:
  `FIRING Service stopped reporting ride-svc :: ride-svc has stopped sending telemetry: it is down or cannot reach the collector.`
- The rule fires when a service seen in the last 15 min has sent no `parkpal_service_up` for 45 s (metrics are pushed, so there is no Prometheus `up`).

## Trace → logs: PASS (API check)
- Logs reach Loki over OTLP with `trace_id`/`span_id` as structured metadata.
- Trace `7e586aee02d75892e2c64f323e605bb3`: Tempo returns it (200), and `{service_name=~".+"} | trace_id="<id>"` in Loki returns its `ride-svc` log line.
- Grafana links both ways: Tempo → Loki (`tracesToLogsV2` custom query) and Loki → Tempo (derived field on the `trace_id` label).

## Dashboards and alerts provisioned
- Dashboards: Park opening traffic, API golden signals, Kafka & CDC, Cache, Business.
- Alerts: service down, p95 > 500 ms (5 m), 5xx > 2% (5 m), consumer lag > 1000, Debezium down, Redis down, pass sell-out.

## k6 load runs (k6 v2.4.0): PASS
Summaries: `gate7-k6-opening-rush.json`, `gate7-k6-lunch-peak.json`. Stack: `RATE_LIMIT_SCALE=1000 ENFORCE_OPENING_HOURS=false pnpm stack`, data from `scripts/load-seed.mjs`.

| Run | Users | Requests | Failed | p95 targets |
|---|---|---|---|---|
| opening-rush | 200 | 25,215 (91/s) | 0.00% | home 10.6 ms (< 500), booking 31 ms (< 800) |
| lunch-peak | 150 | 20,787 (77/s) | 0.72% | menu 5.6 ms (< 300), order 25 ms (< 800) |

What the dashboards read during the runs (Prometheus):
- Guest BFF peak ~126 req/s.
- Cache hit ratio: home 63–69%, menu 99.9%.
- Kafka consumer lag: max 0.
- Bookings: 608 in the opening-rush window. Food orders: ~6,970 in the lunch window.
- Lunch-peak failures were all 404 on `/tickets/link`: its users reused ticket numbers the opening rush had already claimed. That's a test-setup artifact, not an app error.

### What the first opening-rush run found
- Signing in on every iteration put 200 argon2 hashes per cycle on the guest BFF: p95 2 s and 0.14% 503s (800 ms upstream timeouts). The script now signs in once per user, as a real guest does.
- Seeded pass windows had ended, so every booking was a 409. The script now books only windows that haven't ended.

## Pending
- Grafana UI screenshots (dashboards during a run, the firing alert, the trace → logs click).
