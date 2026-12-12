import { createHmac, randomUUID } from 'node:crypto';
import { ErrorCodes, type Pass } from '@parkpal/contracts';
import { schema, type Db } from '@parkpal/db';
import { parkToday } from '@parkpal/park-data';
import { AppError, type Redis } from '@parkpal/shared';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { releaseSeats, reserveSeats } from './slots.js';

export interface BookingDeps {
  db: Db;
  redis: Redis;
  qrSecret: string;
  maxActivePasses: number;
  timeZone: string;
  now: () => Date;
}

const ACTIVE = ['BOOKED', 'CALLED'] as const;

export const qrToken = (secret: string, reservationId: string) =>
  `${reservationId}.${createHmac('sha256', secret).update(`pass:${reservationId}`).digest('base64url').slice(0, 22)}`;

/** Postgres error code for a unique violation, wherever drizzle wrapped it. */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === '23505' || e.cause?.code === '23505';
}

export async function bookPass(
  d: BookingDeps,
  userId: string,
  slotId: string,
  partySize: number,
): Promise<Pass> {
  const now = d.now();
  const [slot] = await d.db
    .select({ s: schema.passSlots, ride: { name: schema.rides.name, status: schema.rides.status } })
    .from(schema.passSlots)
    .innerJoin(schema.rides, eq(schema.rides.id, schema.passSlots.rideId))
    .where(eq(schema.passSlots.id, slotId));
  if (!slot) throw new AppError(ErrorCodes.NOT_FOUND, 'Slot not found');
  if (slot.s.windowEnd <= now)
    throw new AppError(ErrorCodes.CONFLICT, 'This window has already ended');
  if (slot.ride.status === 'CLOSED')
    throw new AppError(ErrorCodes.CONFLICT, 'This ride is closed today');

  // The ticket must be the user's, active, for the slot's park day, and big enough for the party.
  const tickets = await d.db
    .select()
    .from(schema.tickets)
    .where(and(eq(schema.tickets.userId, userId), eq(schema.tickets.status, 'ACTIVE')));
  const slotDay = parkToday(d.timeZone, slot.s.windowStart);
  const ticket = tickets.find((t) => t.parkDate === slotDay);
  if (!ticket) throw new AppError(ErrorCodes.FORBIDDEN, 'You need an active ticket for this day');
  if (partySize > ticket.partySize)
    throw new AppError(ErrorCodes.VALIDATION, `Your ticket covers ${ticket.partySize} guests`);

  const left = await reserveSeats(
    d.redis,
    slotId,
    slot.s.capacity - slot.s.booked,
    partySize,
    slot.s.windowEnd,
  );
  if (left < 0) throw new AppError(ErrorCodes.SLOT_FULL, 'This window is full. Try another time.');

  const id = randomUUID();
  try {
    await d.db.transaction(async (tx) => {
      // Serialise bookings per ticket so the "max active passes" check can't race.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${ticket.id}))`);
      const [{ n } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.reservations)
        .innerJoin(schema.passSlots, eq(schema.passSlots.id, schema.reservations.slotId))
        .where(
          and(
            eq(schema.reservations.ticketId, ticket.id),
            inArray(schema.reservations.status, ACTIVE),
            gt(schema.passSlots.windowEnd, now),
          ),
        );
      if (n >= d.maxActivePasses)
        throw new AppError(
          ErrorCodes.PASS_LIMIT,
          `You can hold ${d.maxActivePasses} passes at a time`,
        );

      await tx.insert(schema.reservations).values({
        id,
        ticketId: ticket.id,
        slotId,
        rideId: slot.s.rideId,
        parkDate: ticket.parkDate,
        partySize,
        qrToken: qrToken(d.qrSecret, id),
      });
      // Final guard: the DB check constraint also forbids booked > capacity.
      const updated = await tx
        .update(schema.passSlots)
        .set({ booked: sql`${schema.passSlots.booked} + ${partySize}` })
        .where(
          and(
            eq(schema.passSlots.id, slotId),
            sql`${schema.passSlots.booked} + ${partySize} <= ${schema.passSlots.capacity}`,
          ),
        )
        .returning({ id: schema.passSlots.id });
      if (!updated.length)
        throw new AppError(ErrorCodes.SLOT_FULL, 'This window is full. Try another time.');
    });
  } catch (err) {
    await releaseSeats(d.redis, slotId, partySize);
    if (isUniqueViolation(err))
      throw new AppError(ErrorCodes.CONFLICT, 'You already have a pass for this ride today');
    throw err;
  }
  return {
    id,
    rideId: slot.s.rideId,
    rideName: slot.ride.name,
    windowStart: slot.s.windowStart.toISOString(),
    windowEnd: slot.s.windowEnd.toISOString(),
    partySize,
    status: 'BOOKED',
  };
}

export async function cancelPass(
  d: BookingDeps,
  userId: string,
  reservationId: string,
): Promise<void> {
  const released = await d.db.transaction(async (tx) => {
    const [r] = await tx
      .select({ r: schema.reservations, userId: schema.tickets.userId })
      .from(schema.reservations)
      .innerJoin(schema.tickets, eq(schema.tickets.id, schema.reservations.ticketId))
      .where(eq(schema.reservations.id, reservationId))
      .for('update');
    if (!r || r.userId !== userId) throw new AppError(ErrorCodes.NOT_FOUND, 'Pass not found');
    if (!ACTIVE.includes(r.r.status as (typeof ACTIVE)[number]))
      throw new AppError(ErrorCodes.CONFLICT, 'This pass is no longer active');
    await tx
      .update(schema.reservations)
      .set({ status: 'CANCELLED' })
      .where(eq(schema.reservations.id, reservationId));
    await tx
      .update(schema.passSlots)
      .set({ booked: sql`${schema.passSlots.booked} - ${r.r.partySize}` })
      .where(eq(schema.passSlots.id, r.r.slotId));
    return r.r;
  });
  await releaseSeats(d.redis, released.slotId, released.partySize);
}
