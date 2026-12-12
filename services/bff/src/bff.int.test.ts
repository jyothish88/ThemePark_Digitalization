import type { AddressInfo } from 'node:net';
import { createServer, type Server } from 'node:http';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { metrics } from '@opentelemetry/api';
import { InternalHeaders, Topics } from '@parkpal/contracts';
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
import { createDiningApp } from '@parkpal/dining-svc/app';
import { createNotifierApp } from '@parkpal/notifier-svc/app';
import { loadParkConfig, parkTimeToUtc } from '@parkpal/park-data';
import { createPassApp } from '@parkpal/pass-svc/app';
import { createRideApp } from '@parkpal/ride-svc/app';
import { createLogger, createRedis } from '@parkpal/shared';
import argon2 from 'argon2';
import { count, eq } from 'drizzle-orm';
import type { Express } from 'express';
import { io as connect } from 'socket.io-client';
import Stripe from 'stripe';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBffApp } from './app.js';
import { createAuth } from './auth.js';
import { createServiceClient } from './clients.js';
import type { BffDeps } from './deps.js';
import { guestOps, opsOps } from './openapi.js';
import { attachRealtime } from './realtime.js';

const reader = new PeriodicExportingMetricReader({
  exporter: new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE),
  exportIntervalMillis: 3_600_000,
});
metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));

const TZ = 'Asia/Kolkata';
const DAY = '2030-01-15';
const TOKEN = 'i'.repeat(32);
const now = () => parkTimeToUtc(DAY, '11:05', TZ);
const park = loadParkConfig();
const env = loadRootEnv();
const urls = await freshTestDatabases(env.databaseUrl, env.mongoUrl, 'parkpal_test_bff');
const { db, pool } = createDb(urls.databaseUrl);
const redis = createRedis(testRedisUrl(env.redisUrl, 11));
const logger = createLogger('bff-test', 'silent');
const servers: Server[] = [];

async function listen(app: Express | ((...a: never[]) => void)) {
  const s = createServer(app as never);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  servers.push(s);
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
const base = { db, redis, logger, internalToken: TOKEN, readiness: {}, timeZone: TZ, now };
const svcUrls = {
  ride: await listen(createRideApp(base)),
  pass: await listen(createPassApp({ ...base, qrSecret: 'q'.repeat(32), maxActivePasses: 3 })),
  dining: await listen(createDiningApp({ ...base, qrSecret: 'q'.repeat(32), enforceHours: false })),
  notifier: await listen(createNotifierApp({ db, logger, internalToken: TOKEN, readiness: {} })),
};
const svc = Object.fromEntries(
  Object.entries(svcUrls).map(([k, u]) => [k, createServiceClient(u, TOKEN, 3000)]),
) as BffDeps['svc'];
const auth = createAuth('a'.repeat(32), redis);
const stripe = new Stripe('sk_test_dummy');
const deps: BffDeps = {
  mode: 'guest',
  db,
  redis,
  logger,
  auth,
  svc,
  park,
  weather: async () => ({ rainLikely: false, summary: 'Dry' }),
  corsOrigins: ['http://localhost:8081'],
  stripe: { client: stripe, webhookSecret: 'whsec_test' },
  timeZone: TZ,
  now,
  readiness: {},
};
const guestApp = createBffApp(deps);
const opsApp = createBffApp({ ...deps, mode: 'ops' });

let guest = '';
let staff = '';
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
let n = 0;
const key = () => ({ [InternalHeaders.IDEMPOTENCY_KEY]: `test-key-${++n}-xyz` });
const clearLimits = async () => {
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
};

beforeAll(async () => {
  await connectMongo(urls.mongoUrl);
  await seedWorld(db, park);
  await ensureSlots(db, park, DAY, TZ);
  await redis.flushdb();
  await db
    .insert(schema.tickets)
    .values({ code: 'WV-TEST-1', wristbandId: 'WB-TEST-1', parkDate: DAY, partySize: 4 });
  await db
    .insert(schema.users)
    .values({
      email: 'ops@test.park',
      displayName: 'Ops',
      passwordHash: await argon2.hash('staff-password-1'),
      role: 'staff',
    });
  const s = await request(guestApp)
    .post('/api/v1/auth/signup')
    .send({ email: 'Priya@Test.park', password: 'guest-password-1', displayName: 'Priya' });
  expect(s.status).toBe(201);
  guest = s.body.accessToken;
  staff = (
    await request(opsApp)
      .post('/api/v1/auth/login')
      .send({ email: 'ops@test.park', password: 'staff-password-1' })
  ).body.accessToken;
  expect(staff).toBeTruthy();
});
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  await Promise.all([pool.end(), redis.quit(), disconnectMongo()]);
});

describe('auth', () => {
  it('rejects every protected route without a token (401) or with a forged one', async () => {
    for (const [app, ops] of [
      [guestApp, guestOps],
      [opsApp, opsOps],
    ] as const) {
      for (const op of ops.filter((o) => o.auth !== 'none')) {
        const path = `/api/v1${op.path.replace(/\{id\}/g, '00000000-0000-4000-8000-000000000000')}`;
        const res = await request(app)[op.method](path).send({});
        expect([op.method, path, res.status]).toEqual([op.method, path, 401]);
      }
    }
    const forged = await request(guestApp)
      .get('/api/v1/me')
      .set(bearer('eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.'));
    expect(forged.status).toBe(401);
  });

  it('signs up, rejects duplicates and weak passwords, logs in, rotates refresh tokens', async () => {
    expect(
      (
        await request(guestApp)
          .post('/api/v1/auth/signup')
          .send({ email: 'priya@test.park', password: 'guest-password-1', displayName: 'P' })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/auth/signup')
          .send({ email: 'x@test.park', password: 'short', displayName: 'X' })
      ).status,
    ).toBe(400);
    await clearLimits();
    expect(
      (
        await request(guestApp)
          .post('/api/v1/auth/login')
          .send({ email: 'priya@test.park', password: 'wrong-password' })
      ).status,
    ).toBe(401);
    const login = await request(guestApp)
      .post('/api/v1/auth/login')
      .send({ email: 'PRIYA@test.park', password: 'guest-password-1' });
    expect(login.status).toBe(200);
    const refreshed = await request(guestApp)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.body.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: login.body.refreshToken })
      ).status,
    ).toBe(401);
    await request(guestApp)
      .post('/api/v1/auth/logout')
      .send({ refreshToken: refreshed.body.refreshToken })
      .expect(204);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: refreshed.body.refreshToken })
      ).status,
    ).toBe(401);
  });

  it('keeps guests out of the ops console and staff out of guest booking', async () => {
    await clearLimits();
    expect(
      (
        await request(opsApp)
          .post('/api/v1/auth/login')
          .send({ email: 'priya@test.park', password: 'guest-password-1' })
      ).status,
    ).toBe(403);
    expect((await request(opsApp).get('/api/v1/ops/kpis').set(bearer(guest))).status).toBe(403);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/passes')
          .set({ ...bearer(staff), ...key() })
          .send({})
      ).status,
    ).toBe(403);
  });

  it('Gate 3: the 6th rapid login from one IP gets 429', async () => {
    await clearLimits();
    const codes = [];
    for (let i = 0; i < 6; i++)
      codes.push(
        (
          await request(guestApp)
            .post('/api/v1/auth/login')
            .send({ email: 'priya@test.park', password: 'nope' })
        ).status,
      );
    expect(codes).toEqual([401, 401, 401, 401, 401, 429]);
    await clearLimits();
  });
});

describe('me', () => {
  it('claims a ticket, manages family and preferences', async () => {
    const h = bearer(guest);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/tickets/link')
          .set(h)
          .send({ code: 'WV-TEST-1', wristbandId: 'WRONG-1' })
      ).status,
    ).toBe(404);
    const linked = await request(guestApp)
      .post('/api/v1/tickets/link')
      .set(h)
      .send({ code: 'WV-TEST-1', wristbandId: 'WB-TEST-1' });
    expect(linked.body.tickets).toHaveLength(1);
    expect(linked.body.email).toBe('priya@test.park');
    const mira = await request(guestApp)
      .post('/api/v1/me/family')
      .set(h)
      .send({ name: 'Mira', heightCm: 98 });
    expect(mira.status).toBe(201);
    await request(guestApp)
      .post('/api/v1/me/family')
      .set(h)
      .send({ name: 'Priya', heightCm: 163 })
      .expect(201);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/me/family')
          .set(h)
          .send({ name: 'Mira', heightCm: 100 })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/me/family')
          .set(h)
          .send({ name: 'Giant', heightCm: 400 })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(guestApp)
          .put(`/api/v1/me/family/${mira.body.id}`)
          .set(h)
          .send({ name: 'Mira', heightCm: 99 })
      ).body.heightCm,
    ).toBe(99);
    expect(
      (
        await request(guestApp)
          .put('/api/v1/me/notifications')
          .set(h)
          .send({ passWindow: true, rideStatus: false, orderReady: true })
      ).status,
    ).toBe(200);
    expect(
      (await request(guestApp).put('/api/v1/me').set(h).send({ displayName: 'Priya S' })).body,
    ).toMatchObject({ displayName: 'Priya S', notificationPrefs: { rideStatus: false } });
    expect((await request(guestApp).get('/api/v1/me/family').set(h)).body).toHaveLength(2);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/me/push-token')
          .set(h)
          .send({ token: 'ExponentPushToken[abc]', platform: 'ios' })
      ).status,
    ).toBe(204);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/me/push-token')
          .set(h)
          .send({ token: 'not-a-token', platform: 'ios' })
      ).status,
    ).toBe(400);
    expect((await request(guestApp).get('/api/v1/me/notifications').set(h)).status).toBe(200);
  });
});

describe('explore', () => {
  it('Gate 3: a second /explore/home within 15 s is a cache hit (header and metric)', async () => {
    const first = await request(guestApp).get('/api/v1/explore/home').set(bearer(guest));
    expect(first.status).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(first.body.rides).toHaveLength(24);
    expect(first.body.degraded).toBe(false);
    const coaster = first.body.rides.find((r: { minHeightCm: number }) => r.minHeightCm >= 120);
    expect(coaster.cannotRide).toEqual(['Mira']);
    const second = await request(guestApp).get('/api/v1/explore/home').set(bearer(guest));
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.body).toEqual(first.body);
    const { resourceMetrics } = await reader.collect();
    const m = resourceMetrics.scopeMetrics
      .flatMap((s) => s.metrics)
      .find((x) => x.descriptor.name === 'bff_cache_requests_total');
    const hits = m?.dataPoints.find(
      (p) => p.attributes.cache === 'home' && p.attributes.result === 'HIT',
    );
    expect(hits?.value).toBeGreaterThanOrEqual(1);
  });

  it('returns degraded: true when a non-critical service is down', async () => {
    await redis.del(...(await redis.keys('cache:bff:home:*')));
    const broken = createBffApp({
      ...deps,
      svc: { ...svc, pass: createServiceClient('http://127.0.0.1:1', TOKEN, 300) },
    });
    const res = await request(broken).get('/api/v1/explore/home').set(bearer(guest));
    expect(res.status).toBe(200);
    expect(res.body.degraded).toBe(true);
    expect(res.body.rides).toHaveLength(24);
    await redis.del(...(await redis.keys('cache:bff:home:*')));
  });

  it('filters rides, serves details, the map and walking routes', async () => {
    const h = bearer(guest);
    const fits = await request(guestApp)
      .get('/api/v1/explore/rides')
      .query({ fitsFamily: 'true', sort: 'name' })
      .set(h);
    expect(fits.body.rides.every((r: { cannotRide: string[] }) => r.cannotRide.length === 0)).toBe(
      true,
    );
    expect(
      (await request(guestApp).get('/api/v1/explore/rides').query({ sort: 'fastest' }).set(h))
        .status,
    ).toBe(400);
    const id = park.rides[0]!.id;
    expect((await request(guestApp).get(`/api/v1/explore/rides/${id}`).set(h)).body).toMatchObject({
      id,
      description: expect.any(String),
    });
    expect((await request(guestApp).get('/api/v1/explore/rides/no-such-ride').set(h)).status).toBe(
      404,
    );
    expect((await request(guestApp).get('/api/v1/explore/map').set(h)).body.svg).toContain(
      `id="${id}"`,
    );
    expect(
      (
        await request(guestApp)
          .get('/api/v1/explore/route')
          .query({ from: id, to: park.cafes[0]!.id })
          .set(h)
      ).body.walkMin,
    ).toBeGreaterThan(0);
    expect(
      (await request(guestApp).get('/api/v1/explore/route').query({ from: id }).set(h)).status,
    ).toBe(400);
  });
});

describe('passes', () => {
  it('Gate 3: a repeated POST /passes with the same Idempotency-Key returns the same pass and books once', async () => {
    const h = bearer(guest);
    const slots = await request(guestApp)
      .get('/api/v1/passes/slots')
      .query({ rideId: 'thunder-loop', date: DAY })
      .set(h);
    expect(slots.body.length).toBe(12);
    const slot = slots.body.find((s: { windowStart: string }) => new Date(s.windowStart) > now());
    const k = key();
    const a = await request(guestApp)
      .post('/api/v1/passes')
      .set({ ...h, ...k })
      .send({ slotId: slot.id, partySize: 2 });
    const b = await request(guestApp)
      .post('/api/v1/passes')
      .set({ ...h, ...k })
      .send({ slotId: slot.id, partySize: 2 });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.headers['idempotent-replay']).toBe('true');
    expect(b.body).toEqual(a.body);
    const [{ c }] = (await db
      .select({ c: count() })
      .from(schema.reservations)
      .where(eq(schema.reservations.slotId, slot.id))) as [{ c: number }];
    expect(c).toBe(1);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/passes')
          .set({ ...h, ...k })
          .send({ slotId: slot.id, partySize: 3 })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/passes')
          .set(h)
          .send({ slotId: slot.id, partySize: 2 })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/passes')
          .set({ ...h, ...key() })
          .send({ slotId: 'x', partySize: 2 })
      ).status,
    ).toBe(400);

    const mine = await request(guestApp).get('/api/v1/passes').set(h);
    expect(mine.body).toHaveLength(1);
    expect(
      (await request(guestApp).get(`/api/v1/passes/${a.body.id}/qr`).set(h)).body.token,
    ).toMatch(/\./);
    // Booking drops the home cache so "hasPass" shows at once.
    const home = await request(guestApp).get('/api/v1/explore/home').set(h);
    expect(home.headers['x-cache']).toBe('MISS');
    expect(home.body.rides.find((r: { id: string }) => r.id === 'thunder-loop').hasPass).toBe(true);
    await request(guestApp).delete(`/api/v1/passes/${a.body.id}`).set(h).expect(204);
    expect((await request(guestApp).delete('/api/v1/passes/nope').set(h)).status).toBe(400);
  });
});

describe('dining', () => {
  let orderId = '';
  it('lists cafés and menus, places an idempotent order', async () => {
    const h = bearer(guest);
    const zone = park.cafes[0]!.zoneId;
    const cafes = await request(guestApp).get('/api/v1/dining/cafes').query({ zone }).set(h);
    expect(cafes.body.every((c: { zoneId: string }) => c.zoneId === zone)).toBe(true);
    expect(
      (await request(guestApp).get('/api/v1/dining/cafes/dino-diner/menu').set(h)).body.categories
        .length,
    ).toBeGreaterThan(0);
    const body = {
      cafeId: 'dino-diner',
      items: [{ menuItemId: 'dd-trex-burger', qty: 2 }],
      pickupAt: null,
    };
    const k = key();
    const a = await request(guestApp)
      .post('/api/v1/dining/orders')
      .set({ ...h, ...k })
      .send(body);
    expect(a.status).toBe(201);
    expect(a.body.totalCents).toBe(2 * 34900);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/dining/orders')
          .set({ ...h, ...k })
          .send(body)
      ).body.id,
    ).toBe(a.body.id);
    expect(
      (
        await request(guestApp)
          .post('/api/v1/dining/orders')
          .set({ ...h, ...key() })
          .send({ cafeId: 'dino-diner', items: [] })
      ).status,
    ).toBe(400);
    orderId = a.body.id;
    expect((await request(guestApp).get('/api/v1/dining/orders').set(h)).body).toHaveLength(1);
    expect(
      (await request(guestApp).get(`/api/v1/dining/orders/${orderId}`).set(h)).body.qrToken,
    ).toBeTruthy();
  });

  it('records Stripe webhooks only with a valid signature', async () => {
    const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    await db
      .insert(schema.payments)
      .values({
        orderId,
        provider: 'stripe',
        providerRef: 'pi_test_1',
        amountCents: order!.totalCents,
      });
    const payload = JSON.stringify({
      id: 'evt_1',
      object: 'event',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_test_1', object: 'payment_intent' } },
    });
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
    const bad = await request(guestApp)
      .post('/api/v1/dining/payments/webhook')
      .set({ 'content-type': 'application/json', 'stripe-signature': 't=1,v1=bad' })
      .send(payload);
    expect(bad.status).toBe(400);
    const ok = await request(guestApp)
      .post('/api/v1/dining/payments/webhook')
      .set({ 'content-type': 'application/json', 'stripe-signature': sig })
      .send(payload);
    expect(ok.status).toBe(200);
    const [pay] = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.providerRef, 'pi_test_1'));
    expect(pay!.status).toBe('SUCCEEDED');
    expect(
      (
        await request(guestApp)
          .post('/api/v1/dining/payments/intent')
          .set(bearer(guest))
          .send({ orderId: 'x' })
      ).status,
    ).toBe(400);
  });

  it('lets kitchen staff run the order through the ops BFF', async () => {
    const h = bearer(staff);
    const board = await request(opsApp)
      .get('/api/v1/ops/orders')
      .query({ cafe: 'dino-diner' })
      .set(h);
    expect(board.body.map((o: { id: string }) => o.id)).toContain(orderId);
    expect(
      (
        await request(opsApp)
          .patch(`/api/v1/ops/orders/${orderId}/status`)
          .set(h)
          .send({ status: 'READY' })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(opsApp)
          .patch(`/api/v1/ops/orders/${orderId}/status`)
          .set(h)
          .send({ status: 'COOKING' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(opsApp)
          .patch(`/api/v1/ops/orders/${orderId}/status`)
          .set(h)
          .send({ status: 'PREPARING' })
      ).body.status,
    ).toBe('PREPARING');
  });
});

describe('ops', () => {
  it('serves KPIs, heatmap, rides, slots and alerts; pauses a ride', async () => {
    const h = bearer(staff);
    const kpis = await request(opsApp).get('/api/v1/ops/kpis').set(h);
    expect(kpis.body).toMatchObject({
      rides: { open: expect.any(Number) },
      degraded: false,
      orders: { active: 1 },
    });
    expect((await request(opsApp).get('/api/v1/ops/heatmap').set(h)).body).toHaveLength(
      park.zones.length,
    );
    expect((await request(opsApp).get('/api/v1/ops/rides').set(h)).body).toHaveLength(24);
    const paused = await request(opsApp)
      .patch('/api/v1/ops/rides/sky-drop/status')
      .set(h)
      .send({ status: 'PAUSED', reason: 'rain' });
    expect(paused.body.status).toBe('PAUSED');
    expect(
      (
        await request(opsApp)
          .patch('/api/v1/ops/rides/sky-drop/status')
          .set(h)
          .send({ status: 'BROKEN' })
      ).status,
    ).toBe(400);
    expect(
      (await request(opsApp).get('/api/v1/ops/alerts').set(h)).body.map(
        (a: { id: string }) => a.id,
      ),
    ).toContain('paused:sky-drop');
    expect((await request(opsApp).get('/api/v1/ops/slots').set(h)).body.length).toBe(24);
    const slots = await request(opsApp)
      .get('/api/v1/ops/slots')
      .query({ rideId: 'log-flume' })
      .set(h);
    expect(
      (
        await request(opsApp)
          .put(`/api/v1/ops/slots/${slots.body[5].id}`)
          .set(h)
          .send({ capacity: 80 })
      ).body.capacity,
    ).toBe(80);
    expect(
      (
        await request(opsApp)
          .put(`/api/v1/ops/slots/${slots.body[5].id}`)
          .set(h)
          .send({ capacity: -1 })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(opsApp)
          .post('/api/v1/ops/passes/call-batch')
          .set(h)
          .send({ rideId: 'log-flume' })
      ).status,
    ).toBe(200);
    expect(
      (await request(opsApp).post('/api/v1/ops/passes/call-batch').set(h).send({})).status,
    ).toBe(400);
  });
});

describe('platform', () => {
  it('serves OpenAPI and Swagger UI, and applies CORS only to allowed origins', async () => {
    expect((await request(guestApp).get('/openapi.json')).body.paths).toHaveProperty(
      '/explore/home',
    );
    const docs = await request(guestApp).get('/docs/').redirects(1);
    expect(docs.status).toBe(200);
    expect(docs.text).toContain('swagger-ui');
    const pre = await request(guestApp)
      .options('/api/v1/me')
      .set({ origin: 'http://localhost:8081', 'access-control-request-method': 'GET' });
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-origin']).toBe('http://localhost:8081');
    expect(
      (await request(guestApp).options('/api/v1/me').set({ origin: 'https://evil.example' }))
        .status,
    ).toBe(403);
  });

  it('mounts exactly the documented routes', async () => {
    for (const [app, ops] of [
      [guestApp, guestOps],
      [opsApp, opsOps],
    ] as const) {
      // Anything not documented falls through to the 404 handler instead of 401.
      const undocumented = await request(app)
        .get('/api/v1/definitely-not-a-route')
        .set(bearer(staff));
      expect(undocumented.status).toBe(404);
      for (const op of ops) {
        const res = await request(app)
          [op.method](`/api/v1${op.path.replace(/\{id\}/g, 'x')}`)
          .set(bearer(app === opsApp ? staff : guest));
        expect([op.path, res.status === 404 && res.body.message === 'Route not found']).toEqual([
          op.path,
          false,
        ]);
      }
    }
  });

  it('pushes live events over Socket.IO to the right sockets', async () => {
    const http = createServer(guestApp);
    const rt = attachRealtime(http, { redis, auth, logger, corsOrigins: [], dining: svc.dining });
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const denied = connect(url, {
      path: '/rt',
      auth: { token: 'nope' },
      transports: ['websocket'],
    });
    await expect(new Promise((_, rej) => denied.on('connect_error', rej))).rejects.toThrow(
      'UNAUTHENTICATED',
    );
    denied.close();

    const sock = connect(url, { path: '/rt', auth: { token: guest }, transports: ['websocket'] });
    await new Promise((r) => sock.on('connect', r));
    const wait = new Promise((r) => sock.on('wait.updated', r));
    rt.emitFor(Topics.WAITS_UPDATED, {
      rideId: 'sky-drop',
      waitMin: 25,
      queueCount: 100,
      ts: new Date().toISOString(),
    });
    expect(await wait).toMatchObject({ rideId: 'sky-drop', waitMin: 25 });
    const me = (await request(guestApp).get('/api/v1/me').set(bearer(guest))).body.id;
    const note = new Promise((r) => sock.on('order.status', r));
    rt.emitFor(Topics.NOTIFICATIONS_OUT, {
      id: '11111111-1111-4111-8111-111111111111',
      userId: me,
      type: 'ORDER_READY',
      title: 'Ready',
      body: 'Window 1',
      data: {},
      createdAt: new Date().toISOString(),
    });
    expect(await note).toMatchObject({ type: 'ORDER_READY' });
    const owned = (await request(guestApp).get('/api/v1/dining/orders').set(bearer(guest))).body[0]
      .id;
    expect(await sock.emitWithAck('subscribe', `order:${owned}`)).toEqual({ ok: true });
    expect(
      await sock.emitWithAck('subscribe', 'order:00000000-0000-4000-8000-000000000000'),
    ).toEqual({ ok: false });
    sock.close();
    await rt.close();
  });
});
