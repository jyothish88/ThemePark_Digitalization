import { Ride, RideStatus } from '@parkpal/contracts';
import { WaitHistory, schema, type Db } from '@parkpal/db';
import { parkTimeToUtc, parkToday } from '@parkpal/park-data';
import {
  AppError,
  createService,
  requireUser,
  validate,
  type Logger,
  type Redis,
} from '@parkpal/shared';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';

export interface RideDeps {
  db: Db;
  redis: Redis;
  logger: Logger;
  internalToken: string;
  timeZone: string;
  readiness: Record<string, () => Promise<unknown>>;
  now?: () => Date;
}

export const waitKey = (rideId: string) => `wait:${rideId}`;

type RideRow = typeof schema.rides.$inferSelect;
const toRide = (r: RideRow): Ride => ({
  id: r.id,
  zoneId: r.zoneId,
  name: r.name,
  category: r.category as Ride['category'],
  minHeightCm: r.minHeightCm,
  throughputPerHr: r.throughputPerHr,
  durationMin: r.durationMin,
  thrillLevel: r.thrillLevel,
  rainSensitive: r.rainSensitive,
  x: r.x,
  y: r.y,
  status: r.status,
  statusReason: r.statusReason,
});

/** Live wait from Redis; null when the ride isn't open or no reading exists yet. */
async function waitsFor(redis: Redis, rides: RideRow[]) {
  const pipe = redis.pipeline();
  for (const r of rides) pipe.hgetall(waitKey(r.id));
  const res = (await pipe.exec()) ?? [];
  return rides.map((r, i) => {
    const h = (res[i]?.[1] ?? {}) as Record<string, string>;
    const live = r.status === 'OPEN' && h.min !== undefined;
    return { waitMin: live ? Number(h.min) : null, waitUpdatedAt: live ? (h.ts ?? null) : null };
  });
}

const StatusBody = z.object({
  status: RideStatus,
  reason: z.string().trim().max(120).nullable().default(null),
});

export function createRideApp(d: RideDeps) {
  const now = d.now ?? (() => new Date());
  return createService({
    name: 'ride-svc',
    logger: d.logger,
    internalToken: d.internalToken,
    readiness: d.readiness,
    routes: (app) => {
      app.get('/rides', async (_req, res) => {
        const rows = await d.db.select().from(schema.rides).orderBy(asc(schema.rides.name));
        const waits = await waitsFor(d.redis, rows);
        res.json(rows.map((r, i) => ({ ...toRide(r), ...waits[i] })));
      });

      app.get('/rides/:id', async (req, res) => {
        const id = validate(z.string().max(64), req.params.id);
        const [row] = await d.db.select().from(schema.rides).where(eq(schema.rides.id, id));
        if (!row) throw new AppError('NOT_FOUND', 'Ride not found');
        const [wait] = await waitsFor(d.redis, [row]);
        const today = parkToday(d.timeZone, now());
        const dayStart = parkTimeToUtc(today, '00:00', d.timeZone);
        const monthAgo = new Date(dayStart.getTime() - 30 * 86_400_000);
        // Hour buckets in park-local time: today's line versus the 30-day typical for the same hour.
        const hourOf = { $hour: { date: '$ts', timezone: d.timeZone } };
        const [today_, typical] = await Promise.all([
          WaitHistory.aggregate<{ _id: number; waitMin: number }>([
            { $match: { rideId: id, ts: { $gte: dayStart } } },
            { $group: { _id: hourOf, waitMin: { $avg: '$waitMin' } } },
            { $sort: { _id: 1 } },
          ]),
          WaitHistory.aggregate<{ _id: number; waitMin: number }>([
            { $match: { rideId: id, ts: { $gte: monthAgo, $lt: dayStart } } },
            { $group: { _id: hourOf, waitMin: { $avg: '$waitMin' } } },
            { $sort: { _id: 1 } },
          ]),
        ]);
        const fmt = (rows: { _id: number; waitMin: number }[]) =>
          rows.map((r) => ({ hour: r._id, waitMin: Math.round(r.waitMin) }));
        res.json({ ...toRide(row), ...wait, trend: { today: fmt(today_), typical: fmt(typical) } });
      });

      // Staff action. The DB update is the event: Debezium turns it into pg.public.rides for every consumer.
      app.patch('/rides/:id/status', async (req, res) => {
        requireUser(req, 'staff', 'admin');
        const id = validate(z.string().max(64), req.params.id);
        const body = validate(StatusBody, req.body);
        const [row] = await d.db
          .update(schema.rides)
          .set({ status: body.status, statusReason: body.status === 'OPEN' ? null : body.reason })
          .where(eq(schema.rides.id, id))
          .returning();
        if (!row) throw new AppError('NOT_FOUND', 'Ride not found');
        d.logger.info({ rideId: id, status: body.status, by: req.user?.id }, 'ride status changed');
        res.json(toRide(row));
      });
    },
  });
}
