// Writes the five Grafana dashboards (guide C7) to infra/grafana/dashboards. Run: node scripts/gen-dashboards.mjs
import { writeFileSync } from 'node:fs';

const ds = { type: 'prometheus', uid: 'prometheus' };
const H = 'http_server_request_duration_seconds';
let id = 0;
const pos = { x: 0, y: 0 };
const place = (w, h) => {
  if (pos.x + w > 24) Object.assign(pos, { x: 0, y: pos.y + 8 });
  const g = { x: pos.x, y: pos.y, w, h };
  pos.x += w;
  return g;
};
const targets = (qs) =>
  qs.map(([expr, legend], i) => ({
    refId: String.fromCharCode(65 + i),
    datasource: ds,
    expr,
    legendFormat: legend,
  }));
const ts = (title, qs, unit = 'short', w = 12) => ({
  id: ++id,
  type: 'timeseries',
  title,
  datasource: ds,
  gridPos: place(w, 8),
  targets: targets(qs),
  fieldConfig: { defaults: { unit, custom: { lineWidth: 2, fillOpacity: 10 } }, overrides: [] },
  options: { legend: { displayMode: 'list', placement: 'bottom' }, tooltip: { mode: 'multi' } },
});
const stat = (title, expr, unit = 'short', thresholds = null, w = 6) => ({
  id: ++id,
  type: 'stat',
  title,
  datasource: ds,
  gridPos: place(w, 4),
  targets: targets([[expr, '']]),
  fieldConfig: {
    defaults: {
      unit,
      thresholds: thresholds ?? { mode: 'absolute', steps: [{ color: 'blue', value: null }] },
    },
    overrides: [],
  },
  options: { reduceOptions: { calcs: ['lastNotNull'] }, colorMode: 'background' },
});
const red = (low, high) => ({
  mode: 'absolute',
  steps: [
    { color: 'red', value: null },
    { color: 'green', value: low },
  ].concat(high ? [{ color: 'red', value: high }] : []),
});
const warn = (at) => ({
  mode: 'absolute',
  steps: [
    { color: 'green', value: null },
    { color: 'red', value: at },
  ],
});

function dashboard(uid, title, description, build) {
  id = 0;
  Object.assign(pos, { x: 0, y: 0 });
  const panels = build();
  writeFileSync(
    `infra/grafana/dashboards/${uid}.json`,
    JSON.stringify(
      {
        uid,
        title,
        description,
        tags: ['parkpal'],
        timezone: 'browser',
        schemaVersion: 39,
        refresh: '10s',
        time: { from: 'now-30m', to: 'now' },
        panels,
      },
      null,
      2,
    ) + '\n',
  );
}

const rps = (sel = '') => `sum by (service_name) (rate(${H}_count${sel}[1m]))`;
const p = (q, by = 'service_name') =>
  `histogram_quantile(${q}, sum by (${by}, le) (rate(${H}_bucket[5m])))`;

dashboard(
  'park-opening',
  '1 · Park opening traffic',
  'Gate rush: requests, logins, sockets and bookings while k6 opening-rush runs.',
  () => [
    stat('Requests / s (all BFFs)', `sum(rate(${H}_count{service_name=~"bff-.*"}[1m]))`, 'reqps'),
    stat('Open sockets', 'sum(parkpal_ws_connections)'),
    stat('Bookings / min', 'sum(rate(parkpal_bookings_total[1m])) * 60'),
    stat(
      'Guest BFF p95',
      `histogram_quantile(0.95, sum by (le) (rate(${H}_bucket{service_name="bff-guest"}[5m])))`,
      's',
      warn(0.5),
    ),
    ts('Requests / s per service', [[rps(), '{{service_name}}']], 'reqps'),
    ts(
      'Logins and home loads / s',
      [
        [
          `sum(rate(${H}_count{service_name="bff-guest",http_route=~".*auth/login"}[1m]))`,
          'logins',
        ],
        [
          `sum(rate(${H}_count{service_name="bff-guest",http_route=~".*explore/home"}[1m]))`,
          'explore/home',
        ],
      ],
      'reqps',
    ),
    ts('Open Socket.IO connections', [
      ['sum by (service_name) (parkpal_ws_connections)', '{{service_name}}'],
    ]),
    ts('Bookings / min per ride', [
      ['sum by (ride) (rate(parkpal_bookings_total[1m])) * 60', '{{ride}}'],
    ]),
  ],
);

dashboard(
  'api-golden',
  '2 · API golden signals',
  'Rate, errors and latency for every service (OTel http server histogram).',
  () => [
    ts('Traffic (req/s)', [[rps(), '{{service_name}}']], 'reqps'),
    ts(
      '5xx error rate',
      [
        [
          `sum by (service_name) (rate(${H}_count{http_response_status_code=~"5.."}[5m])) / sum by (service_name) (rate(${H}_count[5m]))`,
          '{{service_name}}',
        ],
      ],
      'percentunit',
    ),
    ts('p95 latency', [[p(0.95), '{{service_name}}']], 's'),
    ts('p99 latency', [[p(0.99), '{{service_name}}']], 's'),
    ts(
      'Guest BFF p95 by route',
      [
        [
          `histogram_quantile(0.95, sum by (http_route, le) (rate(${H}_bucket{service_name="bff-guest"}[5m])))`,
          '{{http_route}}',
        ],
      ],
      's',
      24,
    ),
    ts(
      '4xx by service',
      [
        [
          `sum by (service_name, http_response_status_code) (rate(${H}_count{http_response_status_code=~"4.."}[5m]))`,
          '{{service_name}} {{http_response_status_code}}',
        ],
      ],
      'reqps',
    ),
    ts('Services reporting', [['max by (service_name) (parkpal_service_up)', '{{service_name}}']]),
  ],
);

dashboard(
  'kafka-cdc',
  '3 · Kafka & CDC',
  'Debezium source health, consumer lag, throughput and dead letters.',
  () => [
    stat('Debezium connector', 'min(parkpal_cdc_connector_up)', 'bool_on_off', red(1)),
    stat('Max consumer lag', 'max(parkpal_kafka_consumer_lag)', 'short', warn(1000)),
    stat(
      'Dead-lettered (1 h)',
      'sum(increase(parkpal_kafka_dlq_total[1h])) or vector(0)',
      'short',
      warn(1),
    ),
    stat('Messages / s', 'sum(rate(parkpal_kafka_messages_total[1m]))'),
    ts(
      'Consumer lag by group and topic',
      [['max by (group, topic) (parkpal_kafka_consumer_lag)', '{{group}} · {{topic}}']],
      'short',
      24,
    ),
    ts('Messages / s by topic and outcome', [
      ['sum by (topic, outcome) (rate(parkpal_kafka_messages_total[1m]))', '{{topic}} {{outcome}}'],
    ]),
    ts('DLQ / s by topic', [['sum by (topic) (rate(parkpal_kafka_dlq_total[5m]))', '{{topic}}']]),
  ],
);

dashboard(
  'cache',
  '4 · Cache',
  'Redis-backed caches: BFF per-user responses and the menu cache-aside.',
  () => [
    stat(
      'Overall hit ratio (5 m)',
      'sum(rate(parkpal_cache_requests_total{result="HIT"}[5m])) / sum(rate(parkpal_cache_requests_total[5m]))',
      'percentunit',
      {
        mode: 'absolute',
        steps: [
          { color: 'red', value: null },
          { color: 'orange', value: 0.5 },
          { color: 'green', value: 0.8 },
        ],
      },
      8,
    ),
    stat(
      'Redis reachable (all services)',
      'min(parkpal_dependency_up{dependency="redis"})',
      'bool_on_off',
      red(1),
      8,
    ),
    stat('Lookups / s', 'sum(rate(parkpal_cache_requests_total[1m]))', 'reqps', null, 8),
    ts(
      'Hit ratio by cache',
      [
        [
          'sum by (cache) (rate(parkpal_cache_requests_total{result="HIT"}[5m])) / sum by (cache) (rate(parkpal_cache_requests_total[5m]))',
          '{{cache}}',
        ],
      ],
      'percentunit',
    ),
    ts(
      'Hits and misses / s',
      [['sum by (cache, result) (rate(parkpal_cache_requests_total[1m]))', '{{cache}} {{result}}']],
      'reqps',
    ),
    ts(
      'Dependencies up',
      [['min by (dependency) (parkpal_dependency_up)', '{{dependency}}']],
      'short',
      24,
    ),
  ],
);

dashboard(
  'business',
  '5 · Business',
  'Bookings, food orders, waits and pass capacity across the park.',
  () => [
    stat('Rides open', 'sum(parkpal_rides{status="OPEN"})'),
    stat('Rides paused', 'sum(parkpal_rides{status="PAUSED"})', 'short', warn(1)),
    stat('Average wait', 'avg(parkpal_ride_wait_minutes)', 'm'),
    stat('Orders waiting pickup', 'sum(parkpal_orders_by_status{status="READY"})'),
    ts('Wait per ride (min)', [['max by (ride) (parkpal_ride_wait_minutes)', '{{ride}}']], 'm', 24),
    ts('Bookings / min', [['sum(rate(parkpal_bookings_total[1m])) * 60', 'bookings']]),
    ts('Food orders / min per café', [
      ['sum by (cafe) (rate(parkpal_orders_total[1m])) * 60', '{{cafe}}'],
    ]),
    ts('Orders by status (24 h)', [['sum by (status) (parkpal_orders_by_status)', '{{status}}']]),
    ts('Pass places left per ride', [['min by (ride) (parkpal_slots_remaining)', '{{ride}}']]),
  ],
);
process.stdout.write('wrote 5 dashboards\n');
