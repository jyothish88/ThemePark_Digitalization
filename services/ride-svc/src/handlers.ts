import { FootfallEvent, RideChange, Topics, type WaitUpdate } from '@parkpal/contracts';
import { Footfall, RideStatusHistory, WaitHistory, schema, type Db } from '@parkpal/db';
import { estimateWaitMin } from '@parkpal/park-data';
import type { Logger, Producer, Redis } from '@parkpal/shared';
import { waitKey } from './app.js';

export interface HandlerDeps {
  db: Db;
  redis: Redis;
  logger: Logger;
  producer: Pick<Producer, 'send'>;
}

/** Ride throughput rarely changes; cache it for a minute instead of querying per footfall event. */
export function throughputCache(db: Db, ttlMs = 60_000) {
  let loadedAt = 0;
  let map = new Map<string, number>();
  return async (rideId: string): Promise<number | undefined> => {
    if (Date.now() - loadedAt > ttlMs || !map.has(rideId)) {
      const rows = await db
        .select({ id: schema.rides.id, t: schema.rides.throughputPerHr })
        .from(schema.rides);
      map = new Map(rows.map((r) => [r.id, r.t]));
      loadedAt = Date.now();
    }
    return map.get(rideId);
  };
}

/** footfall.raw → wait minutes in Redis (live) + Mongo (history) → waits.updated for the BFF realtime gateway. */
export async function handleFootfall(
  d: HandlerDeps,
  throughput: (id: string) => Promise<number | undefined>,
  value: unknown,
) {
  const e = FootfallEvent.parse(value);
  const t = await throughput(e.rideId);
  if (!t) {
    d.logger.warn({ rideId: e.rideId }, 'footfall for unknown ride ignored');
    return;
  }
  const waitMin = estimateWaitMin(e.queueCount, t);
  const ts = new Date(e.ts);
  await d.redis
    .multi()
    .hset(waitKey(e.rideId), { min: waitMin, queue: e.queueCount, ts: e.ts })
    .expire(waitKey(e.rideId), 300)
    .exec();
  await Promise.all([
    Footfall.create({ ts, rideId: e.rideId, queueCount: e.queueCount, entries: e.entries }),
    WaitHistory.create({ ts, rideId: e.rideId, waitMin }),
  ]);
  const update: WaitUpdate = { rideId: e.rideId, waitMin, queueCount: e.queueCount, ts: e.ts };
  await d.producer.send({
    topic: Topics.WAITS_UPDATED,
    messages: [{ key: e.rideId, value: JSON.stringify(update) }],
  });
}

/** pg.public.rides (CDC) → status history in Mongo. A status change also invalidates the live wait. */
export async function handleRideChange(d: HandlerDeps, value: unknown) {
  const c = RideChange.parse(value);
  if (!c.after || !c.before || c.before.status === c.after.status) return;
  await RideStatusHistory.create({
    rideId: c.after.id,
    from: c.before.status,
    to: c.after.status,
    reason: c.after.status_reason ?? null,
    actor: 'ops',
    ts: new Date(c.source.ts_ms),
  });
  if (c.after.status !== 'OPEN') await d.redis.del(waitKey(c.after.id));
}
