import { ensureSlots, schema, type Db } from '@parkpal/db';
import { addDays, parkToday, type ParkConfig } from '@parkpal/park-data';
import type { Logger, Redis } from '@parkpal/shared';
import { sql } from 'drizzle-orm';

export const CALL_AHEAD_MIN = 10;

/**
 * One scheduler pass. Each update is idempotent, so overlapping runs are harmless;
 * the Redis lock only avoids wasted work when several replicas run.
 * Status changes here are what CDC turns into "your window is open" notifications.
 */
export async function schedulerTick(db: Db, now: Date) {
  const r = schema.reservations;
  const s = schema.passSlots;
  const called = await db.execute(sql`
    update ${r} set status = 'CALLED', updated_at = now()
    from ${s}
    where ${r.slotId} = ${s.id} and ${r.status} = 'BOOKED'
      and ${s.windowStart} <= ${new Date(now.getTime() + CALL_AHEAD_MIN * 60_000)} and ${s.windowEnd} > ${now}`);
  const expired = await db.execute(sql`
    update ${r} set status = 'EXPIRED', updated_at = now()
    from ${s}
    where ${r.slotId} = ${s.id} and ${r.status} in ('BOOKED', 'CALLED') and ${s.windowEnd} <= ${now}`);
  return { called: called.rowCount ?? 0, expired: expired.rowCount ?? 0 };
}

export function startScheduler(o: {
  db: Db;
  redis: Redis;
  logger: Logger;
  config: ParkConfig;
  timeZone: string;
  intervalMs: number;
}) {
  let slotsReadyFor = '';
  const run = async () => {
    const lock = await o.redis.set(
      'lock:pass-scheduler',
      '1',
      'PX',
      Math.max(1000, o.intervalMs - 500),
      'NX',
    );
    if (!lock) return;
    const now = new Date();
    const today = parkToday(o.timeZone, now);
    if (slotsReadyFor !== today) {
      // Tomorrow's slots exist before midnight, so early bookers never see an empty day.
      await ensureSlots(o.db, o.config, today, o.timeZone);
      await ensureSlots(o.db, o.config, addDays(today, 1), o.timeZone);
      slotsReadyFor = today;
    }
    const res = await schedulerTick(o.db, now);
    if (res.called || res.expired) o.logger.info(res, 'scheduler tick');
  };
  const timer = setInterval(
    () => run().catch((err) => o.logger.error({ err }, 'scheduler tick failed')),
    o.intervalMs,
  );
  void run().catch((err) => o.logger.error({ err }, 'scheduler tick failed'));
  return () => clearInterval(timer);
}
