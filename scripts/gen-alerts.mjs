// Writes Grafana alert rules (guide C7) to infra/grafana/provisioning/alerting/rules.json. Run: node scripts/gen-alerts.mjs
import { writeFileSync } from 'node:fs';

const H = 'http_server_request_duration_seconds';
/** One rule: a Prometheus instant query, alerting per series where `value <op> threshold`. */
const rule = (uid, title, expr, op, threshold, forDur, severity, summary) => ({
  uid,
  title,
  condition: 'B',
  data: [
    {
      refId: 'A',
      relativeTimeRange: { from: 600, to: 0 },
      datasourceUid: 'prometheus',
      model: { refId: 'A', expr, instant: true },
    },
    {
      refId: 'B',
      datasourceUid: '__expr__',
      model: {
        refId: 'B',
        type: 'threshold',
        expression: 'A',
        conditions: [{ evaluator: { type: op, params: [threshold] } }],
      },
    },
  ],
  // An empty result means nothing is wrong (every rule selects only the bad series).
  noDataState: 'OK',
  execErrState: 'Error',
  for: forDur,
  labels: { severity, team: 'parkpal' },
  annotations: { summary },
});

const rules = [
  rule(
    'service-down',
    'Service stopped reporting',
    // Seen in the last 15 min but silent for 45 s (metrics export every 10 s).
    'max by (service_name) (max_over_time(parkpal_service_up[15m])) unless on (service_name) max by (service_name) (max_over_time(parkpal_service_up[45s]))',
    'gt',
    0,
    '15s',
    'critical',
    '{{ $labels.service_name }} has stopped sending telemetry: it is down or cannot reach the collector.',
  ),
  rule(
    'p95-latency',
    'p95 latency above 500 ms',
    `histogram_quantile(0.95, sum by (service_name, le) (rate(${H}_bucket[5m])))`,
    'gt',
    0.5,
    '5m',
    'warning',
    '{{ $labels.service_name }} p95 is {{ humanizeDuration $values.A.Value }} (limit 500 ms).',
  ),
  rule(
    'error-rate',
    '5xx rate above 2%',
    `sum by (service_name) (rate(${H}_count{http_response_status_code=~"5.."}[5m])) / sum by (service_name) (rate(${H}_count[5m]))`,
    'gt',
    0.02,
    '5m',
    'critical',
    '{{ $labels.service_name }} is failing {{ humanizePercentage $values.A.Value }} of requests.',
  ),
  rule(
    'consumer-lag',
    'Kafka consumer lag above 1000',
    'max by (group, topic) (parkpal_kafka_consumer_lag)',
    'gt',
    1000,
    '2m',
    'warning',
    '{{ $labels.group }} is {{ $values.A.Value }} messages behind on {{ $labels.topic }}.',
  ),
  rule(
    'cdc-down',
    'Debezium connector down',
    'min by (connector) (parkpal_cdc_connector_up)',
    'lt',
    1,
    '1m',
    'critical',
    'CDC connector {{ $labels.connector }} is not RUNNING: guests stop seeing ride, pass and order changes.',
  ),
  rule(
    'redis-down',
    'Redis unreachable',
    'min by (service_name) (parkpal_dependency_up{dependency="redis"})',
    'lt',
    1,
    '30s',
    'critical',
    '{{ $labels.service_name }} cannot reach Redis: caches, rate limits and pass counters are affected.',
  ),
  rule(
    'slot-sellout',
    'Virtual-pass windows sold out',
    'min by (ride) (parkpal_slots_remaining)',
    'lt',
    1,
    '0s',
    'info',
    'Every upcoming pass window for {{ $labels.ride }} is full. Consider adding capacity in the ops console.',
  ),
];

writeFileSync(
  'infra/grafana/provisioning/alerting/rules.json',
  JSON.stringify(
    {
      apiVersion: 1,
      groups: [{ orgId: 1, name: 'parkpal', folder: 'ParkPal', interval: '10s', rules }],
    },
    null,
    2,
  ) + '\n',
);
process.stdout.write(`wrote ${rules.length} alert rules\n`);
