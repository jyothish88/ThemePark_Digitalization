import { metrics, type Attributes, type Counter } from '@opentelemetry/api';

/**
 * Custom metrics (guide C7). OTel instruments, exported with traces by the SDK in otel.ts.
 * Created lazily so the provider that `--import @parkpal/shared/otel` registers is the one used; a no-op without it.
 */
const counters = new Map<string, Counter>();
const meter = () => metrics.getMeter('parkpal');

/** Increment a counter, e.g. count('parkpal.bookings', { ride: 'sky-drop' }). */
export function count(name: string, attrs: Attributes = {}, by = 1) {
  let c = counters.get(name);
  if (!c) counters.set(name, (c = meter().createCounter(name)));
  c.add(by, attrs);
}

/** A gauge read on every export (every 10 s): return one [value, labels] pair per series. */
export function gauge(
  name: string,
  description: string,
  read: () => Promise<[number, Attributes][]> | [number, Attributes][],
) {
  meter()
    .createObservableGauge(name, { description })
    .addCallback(async (r) => {
      try {
        for (const [v, a] of await read()) r.observe(v, a);
      } catch {
        // A failed read skips this export; the series goes stale and dashboards show the gap.
      }
    });
}

/** parkpal.service.up = 1 while the process is exporting; alerts fire when a service stops reporting. */
export function heartbeat() {
  gauge('parkpal.service.up', 'Always 1 while the service is running', () => [[1, {}]]);
}

const lag = new Map<string, { value: number; attrs: Attributes }>();
let lagGauge = false;
/** Latest offset lag per consumer group, topic and partition, from kafkajs batch events. */
export function recordLag(group: string, topic: string, partition: number, value: number) {
  lag.set(`${group}|${topic}|${partition}`, { value, attrs: { group, topic, partition } });
  if (!lagGauge) {
    lagGauge = true;
    gauge('parkpal.kafka.consumer.lag', 'Messages behind the partition end', () =>
      [...lag.values()].map((l) => [l.value, l.attrs]),
    );
  }
}
