import { InternalHeaders } from '@parkpal/contracts';
import {
  connectMongo,
  createDb,
  disconnectMongo,
  freshTestDatabases,
  loadRootEnv,
  schema,
  seedWorld,
  testRedisUrl,
} from '@parkpal/db';
import { loadParkConfig, parkTimeToUtc } from '@parkpal/park-data';
import { createLogger, createRedis } from '@parkpal/shared';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDiningApp } from './app.js';

const TZ = 'Asia/Kolkata';
const TOKEN = 't'.repeat(32);
let clock = parkTimeToUtc('2030-01-15', '12:30', TZ);

const env = loadRootEnv();
const urls = await freshTestDatabases(env.databaseUrl, env.mongoUrl, 'parkpal_test_dining');
const { db, pool } = createDb(urls.databaseUrl);
const redis = createRedis(testRedisUrl(env.redisUrl, 12));
const app = createDiningApp({
  db,
  redis,
  logger: createLogger('dining-test', 'silent'),
  internalToken: TOKEN,
  qrSecret: 'q'.repeat(32),
  timeZone: TZ,
  enforceHours: true,
  now: () => clock,
  readiness: {},
});

const as = (id: string, role = 'guest') => ({
  [InternalHeaders.TOKEN]: TOKEN,
  [InternalHeaders.USER_ID]: id,
  [InternalHeaders.USER_ROLE]: role,
});
const KITCHEN = as('00000000-0000-4000-8000-00000000cccc', 'kitchen');
let guest = '';
let other = '';
let n = 0;
const order = (body: object, who = guest, key = `key-${++n}-abcdef`) =>
  request(app)
    .post('/orders')
    .set({ ...as(who), [InternalHeaders.IDEMPOTENCY_KEY]: key })
    .send(body);
const burger = {
  cafeId: 'dino-diner',
  items: [
    { menuItemId: 'dd-trex-burger', qty: 1 },
    { menuItemId: 'dd-nugget-box', qty: 1 },
  ],
  pickupAt: null,
};

beforeAll(async () => {
  await connectMongo(urls.mongoUrl);
  await seedWorld(db, loadParkConfig());
  await redis.flushdb();
  const users = await db
    .insert(schema.users)
    .values([
      { email: 'a@test.park', displayName: 'A', passwordHash: 'x' },
      { email: 'b@test.park', displayName: 'B', passwordHash: 'x' },
    ])
    .returning({ id: schema.users.id });
  [guest, other] = users.map((u) => u.id) as [string, string];
});
afterAll(async () => {
  await Promise.all([pool.end(), redis.quit(), disconnectMongo()]);
});

describe('menus and cafés', () => {
  it('lists cafés with live load', async () => {
    const res = await request(app).get('/cafes').set(as(guest));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(9);
    expect(res.body[0]).toMatchObject({ busy: 'low', queuedOrders: 0, open: expect.any(Boolean) });
  });
  it('serves menus from cache after the first read', async () => {
    expect(
      (await request(app).get('/cafes/dino-diner/menu').set(as(guest))).body.categories.length,
    ).toBeGreaterThan(0);
    expect(await redis.exists('menu:dino-diner')).toBe(1);
    expect((await request(app).get('/cafes/nope/menu').set(as(guest))).status).toBe(404);
  });
});

describe('placing orders', () => {
  it('prices from the server menu and ignores client prices', async () => {
    const res = await order({
      ...burger,
      items: [...burger.items.map((i) => ({ ...i, unitCents: 1 }))],
    });
    expect(res.status).toBe(201);
    expect(res.body.totalCents).toBe(34900 + 19900);
    expect(res.body.status).toBe('PLACED');
  });
  it('returns the same order when the idempotency key is replayed', async () => {
    const first = await order(burger, guest, 'replay-key-123');
    const again = await order(burger, guest, 'replay-key-123');
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    expect((await order(burger, other, 'replay-key-123')).status).toBe(409);
  });
  it('merges repeated lines and rejects unknown items', async () => {
    const merged = await order({
      cafeId: 'dino-diner',
      items: [
        { menuItemId: 'dd-fruit-cup', qty: 2 },
        { menuItemId: 'dd-fruit-cup', qty: 1 },
      ],
      pickupAt: null,
    });
    expect(merged.body.items).toEqual([{ name: 'Fruit cup', qty: 3, unitCents: 9900 }]);
    const bad = await order({
      cafeId: 'dino-diner',
      items: [{ menuItemId: 'pp-margherita', qty: 1 }],
      pickupAt: null,
    });
    expect(bad.status).toBe(400);
    expect(bad.body.details.unknown).toEqual(['pp-margherita']);
  });
  it('enforces opening hours and requires an idempotency key', async () => {
    clock = parkTimeToUtc('2030-01-15', '09:30', TZ); // Dino Diner opens 10:30
    expect((await order(burger)).status).toBe(409);
    clock = parkTimeToUtc('2030-01-15', '12:30', TZ);
    expect((await request(app).post('/orders').set(as(guest)).send(burger)).status).toBe(400);
  });
});

describe('order state machine', () => {
  it('runs the happy path and assigns a pickup window when ready', async () => {
    const id = (await order(burger)).body.id;
    const step = (status: string, who = KITCHEN) =>
      request(app).patch(`/orders/${id}/status`).set(who).send({ status });
    expect((await step('PREPARING')).body.status).toBe('PREPARING');
    const ready = await step('READY');
    expect(ready.body.status).toBe('READY');
    expect(ready.body.pickupWindow).toBeGreaterThanOrEqual(1);
    expect((await step('PICKED_UP')).body.status).toBe('PICKED_UP');
  });
  it('rejects illegal transitions', async () => {
    const id = (await order(burger)).body.id;
    const res = await request(app)
      .patch(`/orders/${id}/status`)
      .set(KITCHEN)
      .send({ status: 'PICKED_UP' });
    expect(res.status).toBe(409);
    expect(res.body.message).toContain('PLACED to PICKED_UP');
    expect(
      (await request(app).patch(`/orders/${id}/status`).set(KITCHEN).send({ status: 'DONE' }))
        .status,
    ).toBe(400);
  });
  it('lets guests cancel only their own order before cooking starts', async () => {
    const id = (await order(burger)).body.id;
    expect(
      (
        await request(app)
          .patch(`/orders/${id}/status`)
          .set(as(other))
          .send({ status: 'CANCELLED' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/orders/${id}/status`)
          .set(as(guest))
          .send({ status: 'PREPARING' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/orders/${id}/status`)
          .set(as(guest))
          .send({ status: 'CANCELLED' })
      ).body.status,
    ).toBe('CANCELLED');
  });
  it('lets only one of two racing kitchen updates win', async () => {
    const id = (await order(burger)).body.id;
    const results = await Promise.all(
      [1, 2].map(() =>
        request(app).patch(`/orders/${id}/status`).set(KITCHEN).send({ status: 'PREPARING' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it('spreads ready trays across pickup windows', async () => {
    const windows = [];
    for (let i = 0; i < 3; i++) {
      const id = (await order(burger)).body.id;
      await request(app).patch(`/orders/${id}/status`).set(KITCHEN).send({ status: 'PREPARING' });
      windows.push(
        (await request(app).patch(`/orders/${id}/status`).set(KITCHEN).send({ status: 'READY' }))
          .body.pickupWindow,
      );
    }
    expect(new Set(windows).size).toBe(3);
  });
});

describe('access', () => {
  it('hides other guests orders and shows the kitchen board to kitchen staff only', async () => {
    const id = (await order(burger)).body.id;
    expect((await request(app).get(`/orders/${id}`).set(as(other))).status).toBe(404);
    expect((await request(app).get(`/orders/${id}`).set(as(guest))).body.qrToken).toMatch(
      new RegExp(`^${id}\\.`),
    );
    expect(
      (await request(app).get('/kitchen/orders').query({ cafeId: 'dino-diner' }).set(as(guest)))
        .status,
    ).toBe(403);
    const board = await request(app)
      .get('/kitchen/orders')
      .query({ cafeId: 'dino-diner' })
      .set(KITCHEN);
    expect(board.body.some((o: { id: string }) => o.id === id)).toBe(true);
    const mine = await request(app).get('/orders').set(as(guest));
    expect(mine.body.every((o: { id: string }) => typeof o.id === 'string')).toBe(true);
  });
});
