import { RideChange } from '@parkpal/contracts';
import { schema, type Db } from '@parkpal/db';
import type { Logger, Redis } from '@parkpal/shared';
import { and, asc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm';
import { releaseSeats, reserveSeats } from './slots.js';

export interface PauseDeps {
  db: Db;
  redis: Redis;
  logger: Logger;
  now: () => Date;
}

/** How far ahead a pause affects passes: the current window and the next one. */
const AFFECTED_AHEAD_MS = 60 * 60_000;

/**
 * pg.public.rides (CDC): when a ride pauses, move every active pass for the current or next window
 * to the earliest later window with room (guide C5 flow 1). Each move is its own transaction; the
 * reservation update is itself a CDC event, which the notifier turns into "your pass moved".
 */
export async function handleRidePaused(d: PauseDeps, value: unknown): Promise<number> {
  const c = RideChange.parse(value);
  if (c.before?.status !== 'OPEN' || c.after?.status !== 'PAUSED') return 0;
  const rideId = c.after.id;
  const now = d.now();
  const { reservations: r, passSlots: s } = schema;

  const affected = await d.db
    .select({ id: r.id, slotId: r.slotId, partySize: r.partySize, windowEnd: s.windowEnd })
    .from(r)
    .innerJoin(s, eq(s.id, r.slotId))
    .where(
      and(
        eq(r.rideId, rideId),
        inArray(r.status, ['BOOKED', 'CALLED']),
        gt(s.windowEnd, now),
        lt(s.windowStart, new Date(now.getTime() + AFFECTED_AHEAD_MS)),
      ),
    );

  let moved = 0;
  for (const res of affected) {
    const candidates = await d.db
      .select()
      .from(s)
      .where(
        and(
          eq(s.rideId, rideId),
          gte(s.windowStart, res.windowEnd),
          sql`${s.capacity} - ${s.booked} >= ${res.partySize}`,
        ),
      )
      .orderBy(asc(s.windowStart))
      .limit(5);
    for (const target of candidates) {
      if (
        (await reserveSeats(
          d.redis,
          target.id,
          target.capacity - target.booked,
          res.partySize,
          target.windowEnd,
        )) < 0
      )
        continue;
      try {
        const ok = await d.db.transaction(async (tx) => {
          const upd = await tx
            .update(r)
            .set({ slotId: target.id, status: 'BOOKED' })
            .where(
              and(
                eq(r.id, res.id),
                eq(r.slotId, res.slotId),
                inArray(r.status, ['BOOKED', 'CALLED']),
              ),
            )
            .returning({ id: r.id });
          if (!upd.length) return false; // cancelled or already moved meanwhile
          await tx
            .update(s)
            .set({ booked: sql`${s.booked} - ${res.partySize}` })
            .where(eq(s.id, res.slotId));
          const into = await tx
            .update(s)
            .set({ booked: sql`${s.booked} + ${res.partySize}` })
            .where(and(eq(s.id, target.id), sql`${s.booked} + ${res.partySize} <= ${s.capacity}`))
            .returning({ id: s.id });
          if (!into.length) throw new Error('target slot filled up');
          return true;
        });
        if (!ok) {
          await releaseSeats(d.redis, target.id, res.partySize);
          break;
        }
        await releaseSeats(d.redis, res.slotId, res.partySize);
        moved++;
        break;
      } catch (err) {
        await releaseSeats(d.redis, target.id, res.partySize);
        d.logger.warn(
          { err, reservationId: res.id, target: target.id },
          'could not move pass, trying next window',
        );
      }
    }
  }
  d.logger.info({ rideId, affected: affected.length, moved }, 'ride paused: passes moved');
  return moved;
}
