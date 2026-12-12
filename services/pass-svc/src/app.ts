import { BookPassRequest, ErrorCodes, Id, type Pass, type Slot } from '@parkpal/contracts';
import { schema } from '@parkpal/db';
import { parkTimeToUtc, parkToday, addDays } from '@parkpal/park-data';
import {
  AppError,
  count,
  createService,
  requireUser,
  validate,
  type Logger,
} from '@parkpal/shared';
import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { bookPass, cancelPass, type BookingDeps } from './booking.js';
import { releaseSeats, remainingFor } from './slots.js';

export interface PassAppDeps extends BookingDeps {
  logger: Logger;
  internalToken: string;
  readiness: Record<string, () => Promise<unknown>>;
}

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export function createPassApp(d: PassAppDeps) {
  const { reservations: r, passSlots: s, tickets: t, rides } = schema;
  return createService({
    name: 'pass-svc',
    logger: d.logger,
    internalToken: d.internalToken,
    readiness: d.readiness,
    routes: (app) => {
      app.get('/slots', async (req, res) => {
        const q = validate(z.object({ rideId: Id, date: IsoDate.optional() }), req.query);
        const day = q.date ?? parkToday(d.timeZone, d.now());
        const from = parkTimeToUtc(day, '00:00', d.timeZone);
        const to = parkTimeToUtc(addDays(day, 1), '00:00', d.timeZone);
        const rows = await d.db
          .select()
          .from(s)
          .where(and(eq(s.rideId, q.rideId), gte(s.windowStart, from), lt(s.windowStart, to)))
          .orderBy(asc(s.windowStart));
        const left = await remainingFor(d.redis, rows);
        const out: Slot[] = rows.map((row, i) => ({
          id: row.id,
          rideId: row.rideId,
          windowStart: row.windowStart.toISOString(),
          windowEnd: row.windowEnd.toISOString(),
          capacity: row.capacity,
          remaining: left[i]!,
        }));
        res.json(out);
      });

      app.get('/passes', async (req, res) => {
        const user = requireUser(req);
        const since = parkTimeToUtc(parkToday(d.timeZone, d.now()), '00:00', d.timeZone);
        const rows = await d.db
          .select({ r, s, rideName: rides.name })
          .from(r)
          .innerJoin(t, eq(t.id, r.ticketId))
          .innerJoin(s, eq(s.id, r.slotId))
          .innerJoin(rides, eq(rides.id, r.rideId))
          .where(and(eq(t.userId, user.id), gte(s.windowEnd, since)))
          .orderBy(asc(s.windowStart), desc(r.createdAt));
        const out: Pass[] = rows.map((x) => ({
          id: x.r.id,
          rideId: x.r.rideId,
          rideName: x.rideName,
          windowStart: x.s.windowStart.toISOString(),
          windowEnd: x.s.windowEnd.toISOString(),
          partySize: x.r.partySize,
          status: x.r.status,
        }));
        res.json(out);
      });

      app.post('/passes', async (req, res) => {
        const user = requireUser(req, 'guest');
        const body = validate(BookPassRequest, req.body);
        const pass = await bookPass(d, user.id, body.slotId, body.partySize);
        count('parkpal.bookings', { ride: pass.rideId });
        res.status(201).json(pass);
      });

      app.delete('/passes/:id', async (req, res) => {
        const user = requireUser(req, 'guest');
        await cancelPass(d, user.id, validate(z.uuid(), req.params.id));
        res.status(204).end();
      });

      app.get('/passes/:id/qr', async (req, res) => {
        const user = requireUser(req);
        const [row] = await d.db
          .select({ token: r.qrToken, status: r.status })
          .from(r)
          .innerJoin(t, eq(t.id, r.ticketId))
          .where(and(eq(r.id, validate(z.uuid(), req.params.id)), eq(t.userId, user.id)));
        if (!row) throw new AppError(ErrorCodes.NOT_FOUND, 'Pass not found');
        res.json({ token: row.token, status: row.status });
      });

      // ---- ops (staff) ----
      app.put('/slots/:id/capacity', async (req, res) => {
        requireUser(req, 'staff', 'admin');
        const id = validate(z.uuid(), req.params.id);
        const { capacity } = validate(
          z.object({ capacity: z.number().int().min(0).max(5000) }),
          req.body,
        );
        const [before] = await d.db.select().from(s).where(eq(s.id, id));
        if (!before) throw new AppError(ErrorCodes.NOT_FOUND, 'Slot not found');
        if (capacity < before.booked)
          throw new AppError(ErrorCodes.CONFLICT, `${before.booked} seats are already booked`);
        await d.db.update(s).set({ capacity }).where(eq(s.id, id));
        await releaseSeats(d.redis, id, capacity - before.capacity);
        res.json({ id, capacity, booked: before.booked });
      });

      app.post('/passes/call-batch', async (req, res) => {
        requireUser(req, 'staff', 'admin');
        const { rideId } = validate(z.object({ rideId: Id }), req.body);
        const now = d.now();
        const [next] = await d.db
          .select({ id: s.id })
          .from(s)
          .where(and(eq(s.rideId, rideId), gte(s.windowEnd, now)))
          .orderBy(asc(s.windowStart))
          .limit(1);
        if (!next) return void res.json({ called: 0 });
        const called = await d.db
          .update(r)
          .set({ status: 'CALLED' })
          .where(and(eq(r.slotId, next.id), inArray(r.status, ['BOOKED'])))
          .returning({ id: r.id });
        res.json({ called: called.length, slotId: next.id });
      });

      app.get('/ops/slots', async (req, res) => {
        requireUser(req, 'staff', 'admin');
        const day = parkToday(d.timeZone, d.now());
        const rows = await d.db
          .select({
            rideId: s.rideId,
            capacity: sql<number>`sum(${s.capacity})::int`,
            booked: sql<number>`sum(${s.booked})::int`,
          })
          .from(s)
          .where(
            and(
              gte(s.windowStart, parkTimeToUtc(day, '00:00', d.timeZone)),
              lt(s.windowStart, parkTimeToUtc(addDays(day, 1), '00:00', d.timeZone)),
            ),
          )
          .groupBy(s.rideId);
        res.json(rows);
      });
    },
  });
}
