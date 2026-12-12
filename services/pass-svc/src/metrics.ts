import { schema, type Db } from '@parkpal/db';
import { gauge, heartbeat, type Redis } from '@parkpal/shared';
import { gt } from 'drizzle-orm';
import { remainingFor } from './slots.js';

/** Places left in return windows that haven't ended, per ride; 0 means sold out (alert). */
export function registerPassMetrics(db: Db, redis: Redis, now: () => Date) {
  heartbeat();
  gauge('parkpal.slots.remaining', 'Virtual-pass places left in upcoming windows', async () => {
    const s = schema.passSlots;
    const rows = await db
      .select({ id: s.id, rideId: s.rideId, capacity: s.capacity, booked: s.booked })
      .from(s)
      .where(gt(s.windowEnd, now()));
    const left = await remainingFor(redis, rows);
    const byRide = new Map<string, number>();
    rows.forEach((r, i) => byRide.set(r.rideId, (byRide.get(r.rideId) ?? 0) + left[i]!));
    return [...byRide].map(([ride, n]) => [n, { ride }]);
  });
}
