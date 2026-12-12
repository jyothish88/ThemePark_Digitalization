import { schema, type Db } from '@parkpal/db';
import { gauge, heartbeat, type Redis } from '@parkpal/shared';
import { waitKey } from './app.js';

/** Live waits and ride status for the business dashboard (guide C7). */
export function registerRideMetrics(db: Db, redis: Redis, connectUrl: string) {
  heartbeat();
  // ride-svc consumes pg.public.rides, so it reports whether the Debezium source feeding it is running.
  gauge(
    'parkpal.cdc.connector.up',
    '1 when the Debezium connector and all its tasks are RUNNING',
    async () => {
      const res = await fetch(`${connectUrl}/connectors/parkpal-pg/status`, {
        signal: AbortSignal.timeout(2000),
      }).catch(() => null);
      const s = res?.ok
        ? ((await res.json()) as { connector: { state: string }; tasks: { state: string }[] })
        : null;
      const up =
        !!s &&
        s.connector.state === 'RUNNING' &&
        s.tasks.length > 0 &&
        s.tasks.every((t) => t.state === 'RUNNING');
      return [[up ? 1 : 0, { connector: 'parkpal-pg' }]];
    },
  );
  const rides = () =>
    db.select({ id: schema.rides.id, status: schema.rides.status }).from(schema.rides);
  gauge('parkpal.ride.wait.minutes', 'Live wait per open ride', async () => {
    const rows = await rides();
    const pipe = redis.pipeline();
    for (const r of rows) pipe.hget(waitKey(r.id), 'min');
    const res = (await pipe.exec()) ?? [];
    return rows.flatMap((r, i) => {
      const v = res[i]?.[1];
      return r.status === 'OPEN' && v != null
        ? [[Number(v), { ride: r.id }] as [number, { ride: string }]]
        : [];
    });
  });
  gauge('parkpal.rides', 'Rides per status', async () => {
    const by = new Map<string, number>([
      ['OPEN', 0],
      ['PAUSED', 0],
      ['CLOSED', 0],
    ]);
    for (const r of await rides()) by.set(r.status, (by.get(r.status) ?? 0) + 1);
    return [...by].map(([status, n]) => [n, { status }]);
  });
}
