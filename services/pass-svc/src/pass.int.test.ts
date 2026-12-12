import type { AddressInfo } from 'node:net';
import { InternalHeaders } from '@parkpal/contracts';
import {
  connectMongo,
  createDb,
  disconnectMongo,
  ensureSlots,
  freshTestDatabases,
  loadRootEnv,
  schema,
  seedWorld,
  testRedisUrl,
} from '@parkpal/db';
import { addDays, loadParkConfig, parkTimeToUtc } from '@parkpal/park-data';
import { createLogger, createRedis } from '@parkpal/shared';
import { asc, eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPassApp } from './app.js';
import { handleRidePaused } from './handlers.js';
import { schedulerTick } from './scheduler.js';
import { slotKey } from './slots.js';

const TZ = 'Asia/Kolkata';
const DAY = '2030-01-15';
const TOKEN = 't'.repeat(32);
let clock = parkTimeToUtc(DAY, '08:00', TZ);
const now = () => clock;

const env = loadRootEnv();
const urls = await freshTestDatabases(env.databaseUrl, env.mongoUrl, 'parkpal_test_pass');
const { db, pool } = createDb(urls.databaseUrl, 40);
const redis = createRedis(testRedisUrl(env.redisUrl, 13));
const logger = createLogger('pass-svc-test', 'silent');
const config = loadParkConfig();
const app = createPassApp({
  db,
  redis,
  logger,
  now,
  qrSecret: 'q'.repeat(32),
  maxActivePasses: 3,
  timeZone: TZ,
  internalToken: TOKEN,
  readiness: {},
});
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const as = (userId: string, role = 'guest') => ({
  [InternalHeaders.TOKEN]: TOKEN,
  [InternalHeaders.USER_ID]: userId,
  [InternalHeaders.USER_ROLE]: role,
});
const STAFF = as('00000000-0000-4000-8000-00000000aaaa', 'staff');

/** Creates `n` guests, each with a ticket for DAY, and returns their user ids. */
async function makeGuests(n: number, prefix: string, partySize = 4) {
  const users = await db
    .insert(schema.users)
    .values(
      Array.from({ length: n }, (_, i) => ({
        email: `${prefix}${i}@test.park`,
        displayName: `${prefix}${i}`,
        passwordHash: 'x',
      })),
    )
    .returning({ id: schema.users.id });
  await db
    .insert(schema.tickets)
    .values(
      users.map((u, i) => ({
        userId: u.id,
        code: `${prefix}-${i}`,
        wristbandId: `wb-${prefix}-${i}`,
        parkDate: DAY,
        partySize,
      })),
    );
  return users.map((u) => u.id);
}
async function slotsFor(rideId: string) {
  return db
    .select()
    .from(schema.passSlots)
    .where(eq(schema.passSlots.rideId, rideId))
    .orderBy(asc(schema.passSlots.windowStart));
}
const book = (userId: string, slotId: string, partySize = 1) =>
  request(base).post('/passes').set(as(userId)).send({ slotId, partySize });

beforeAll(async () => {
  await connectMongo(urls.mongoUrl);
  await seedWorld(db, config);
  await ensureSlots(db, config, DAY, TZ);
  await redis.flushdb();
});
afterAll(async () => {
  server.close();
  await Promise.all([pool.end(), redis.quit(), disconnectMongo()]);
});

describe('Gate 2: concurrent booking', () => {
  it('200 parallel bookings on a 50-seat window: exactly 50 succeed', async () => {
    const [slot] = await slotsFor('sky-drop');
    await db
      .update(schema.passSlots)
      .set({ capacity: 50 })
      .where(eq(schema.passSlots.id, slot!.id));
    const guests = await makeGuests(200, 'rush');

    const results = await Promise.all(guests.map((g) => book(g, slot!.id)));
    const ok = results.filter((r) => r.status === 201);
    const full = results.filter((r) => r.status === 409 && r.body.code === 'SLOT_FULL');
    expect(ok).toHaveLength(50);
    expect(full).toHaveLength(150);

    const [after] = await db
      .select()
      .from(schema.passSlots)
      .where(eq(schema.passSlots.id, slot!.id));
    expect(after!.booked).toBe(50);
    const [{ n }] = (
      await db.execute<{ n: number }>(
        sql`select count(*)::int as n from reservations where slot_id = ${slot!.id}`,
      )
    ).rows as [{ n: number }];
    expect(n).toBe(50);
    expect(await redis.get(slotKey(slot!.id))).toBe('0');
  });
});

describe('booking rules', () => {
  it('limits a ticket to 3 active passes, even when requests race', async () => {
    const [g] = await makeGuests(1, 'limit');
    const rides = [
      'thunder-loop',
      'canyon-runner',
      'temple-quest',
      'rapids-rush',
      'dragon-flight',
      'wizard-tower',
    ];
    const slotIds = await Promise.all(rides.map(async (r) => (await slotsFor(r))[3]!.id));
    const results = await Promise.all(slotIds.map((id) => book(g!, id)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.body.code === 'PASS_LIMIT_REACHED')).toHaveLength(3);
  });

  it('allows one active pass per ride per day and gives the seat back', async () => {
    const [g] = await makeGuests(1, 'dup');
    const [s1, s2] = await slotsFor('log-flume');
    expect((await book(g!, s1!.id)).status).toBe(201);
    const left = await redis.get(slotKey(s2!.id));
    const dup = await book(g!, s2!.id);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('CONFLICT');
    // The rejected booking must not leak a seat.
    const slots = (
      await request(base).get('/slots').query({ rideId: 'log-flume', date: DAY }).set(as(g!))
    ).body;
    expect(slots[1].remaining).toBe(left === null ? s2!.capacity : Number(left));
  });

  it('checks ticket ownership and party size', async () => {
    const [slot] = await slotsFor('tidal-wave');
    const noTicket = await request(base)
      .post('/passes')
      .set(as('00000000-0000-4000-8000-000000000999'))
      .send({ slotId: slot!.id, partySize: 1 });
    expect(noTicket.status).toBe(403);
    const [g] = await makeGuests(1, 'party', 2);
    expect((await book(g!, slot!.id, 3)).status).toBe(400);
    expect(
      (await request(base).post('/passes').set(STAFF).send({ slotId: slot!.id, partySize: 1 }))
        .status,
    ).toBe(403);
  });

  it('cancels a pass and restores the seats', async () => {
    const [g] = await makeGuests(1, 'cancel');
    const [slot] = await slotsFor('magic-teacups');
    const pass = (await book(g!, slot!.id, 3)).body;
    const before = (
      await db.select().from(schema.passSlots).where(eq(schema.passSlots.id, slot!.id))
    )[0]!;
    expect(before.booked).toBe(3);
    expect((await request(base).delete(`/passes/${pass.id}`).set(as(g!))).status).toBe(204);
    const after = (
      await db.select().from(schema.passSlots).where(eq(schema.passSlots.id, slot!.id))
    )[0]!;
    expect(after.booked).toBe(0);
    expect(Number(await redis.get(slotKey(slot!.id)))).toBe(slot!.capacity);
    expect((await request(base).delete(`/passes/${pass.id}`).set(as(g!))).status).toBe(409);
  });

  it('returns the QR token only to the owner', async () => {
    const [g, other] = await makeGuests(2, 'qr');
    const [slot] = await slotsFor('crystal-maze');
    const pass = (await book(g!, slot!.id)).body;
    const mine = await request(base).get(`/passes/${pass.id}/qr`).set(as(g!));
    expect(mine.status).toBe(200);
    expect(mine.body.token).toMatch(new RegExp(`^${pass.id}\\.`));
    expect((await request(base).get(`/passes/${pass.id}/qr`).set(as(other!))).status).toBe(404);
  });
});

describe('scheduler and rain pause', () => {
  it('calls guests 10 minutes ahead and expires old passes', async () => {
    const [g] = await makeGuests(1, 'sched');
    const slots = await slotsFor('enchanted-voyage');
    const first = (await book(g!, slots[0]!.id)).body; // 09:00-10:00
    clock = parkTimeToUtc(DAY, '08:52', TZ);
    expect((await schedulerTick(db, clock)).called).toBeGreaterThanOrEqual(1);
    const [r1] = await db
      .select()
      .from(schema.reservations)
      .where(eq(schema.reservations.id, first.id));
    expect(r1!.status).toBe('CALLED');
    clock = parkTimeToUtc(DAY, '10:01', TZ);
    await schedulerTick(db, clock);
    const [r2] = await db
      .select()
      .from(schema.reservations)
      .where(eq(schema.reservations.id, first.id));
    expect(r2!.status).toBe('EXPIRED');
    clock = parkTimeToUtc(DAY, '08:00', TZ);
  });

  it('moves passes in the current window to the next free window when a ride pauses', async () => {
    const [g] = await makeGuests(1, 'rain');
    const slots = await slotsFor('aqua-twister');
    const pass = (await book(g!, slots[0]!.id, 2)).body; // 09:00-10:00
    clock = parkTimeToUtc(DAY, '09:20', TZ);
    const row = { id: 'aqua-twister', name: 'Aqua Twister', status_reason: 'rain' };
    const moved = await handleRidePaused(
      { db, redis, logger, now },
      {
        before: { ...row, status: 'OPEN' },
        after: { ...row, status: 'PAUSED' },
        op: 'u',
        source: { lsn: 1, ts_ms: 0 },
      },
    );
    expect(moved).toBe(1);
    const [r] = await db
      .select()
      .from(schema.reservations)
      .where(eq(schema.reservations.id, pass.id));
    expect(r!.slotId).toBe(slots[1]!.id);
    const [old, next] = await Promise.all(
      [slots[0]!, slots[1]!].map(
        async (s) =>
          (await db.select().from(schema.passSlots).where(eq(schema.passSlots.id, s.id)))[0]!,
      ),
    );
    expect(old!.booked).toBe(0);
    expect(next!.booked).toBe(2);
    clock = parkTimeToUtc(DAY, '08:00', TZ);
  });
});

describe('ops', () => {
  it('refuses to cut capacity below what is booked', async () => {
    const [slot] = await slotsFor('sky-drop');
    const res = await request(base)
      .put(`/slots/${slot!.id}/capacity`)
      .set(STAFF)
      .send({ capacity: 10 });
    expect(res.status).toBe(409);
    expect(
      (await request(base).put(`/slots/${slot!.id}/capacity`).set(STAFF).send({ capacity: 60 }))
        .status,
    ).toBe(200);
    expect(await redis.get(slotKey(slot!.id))).toBe('10');
  });

  it('creates slots for a new day idempotently', async () => {
    const next = addDays(DAY, 1);
    expect(await ensureSlots(db, config, next, TZ)).toBe(288);
    await ensureSlots(db, config, next, TZ);
    const [{ n }] = (
      await db.execute<{ n: number }>(
        sql`select count(*)::int as n from pass_slots where window_start >= ${parkTimeToUtc(next, '00:00', TZ)}`,
      )
    ).rows as [{ n: number }];
    expect(n).toBe(288);
  });
});
