import { InternalHeaders, Topics } from '@parkpal/contracts';
import {
  RideStatusHistory,
  connectMongo,
  createDb,
  disconnectMongo,
  freshTestDatabases,
  loadRootEnv,
  seedWorld,
  testRedisUrl,
} from '@parkpal/db';
import { loadParkConfig } from '@parkpal/park-data';
import { createLogger, createRedis } from '@parkpal/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRideApp, waitKey } from './app.js';
import { handleFootfall, handleRideChange, throughputCache } from './handlers.js';

const TOKEN = 't'.repeat(32);
const STAFF = {
  [InternalHeaders.TOKEN]: TOKEN,
  [InternalHeaders.USER_ID]: '00000000-0000-4000-8000-000000000001',
  [InternalHeaders.USER_ROLE]: 'staff',
};
const GUEST = { ...STAFF, [InternalHeaders.USER_ROLE]: 'guest' };

const env = loadRootEnv();
const urls = await freshTestDatabases(env.databaseUrl, env.mongoUrl, 'parkpal_test_ride');
const { db, pool } = createDb(urls.databaseUrl);
const redis = createRedis(testRedisUrl(env.redisUrl, 14));
const logger = createLogger('ride-svc-test', 'silent');
const producer = { send: vi.fn(async () => []) };
const deps = { db, redis, logger, producer };
const app = createRideApp({
  db,
  redis,
  logger,
  internalToken: TOKEN,
  timeZone: 'Asia/Kolkata',
  readiness: {},
});

beforeAll(async () => {
  await connectMongo(urls.mongoUrl);
  await seedWorld(db, loadParkConfig());
  await redis.flushdb();
});
afterAll(async () => {
  await Promise.all([pool.end(), redis.quit(), disconnectMongo()]);
});

describe('ride-svc', () => {
  it('rejects calls without the internal token', async () => {
    const res = await request(app).get('/rides');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('lists all rides with no wait before any footfall', async () => {
    const res = await request(app).get('/rides').set(GUEST);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(24);
    expect(res.body.every((r: { waitMin: unknown }) => r.waitMin === null)).toBe(true);
  });

  it('turns footfall into a live wait and publishes waits.updated', async () => {
    await handleFootfall(deps, throughputCache(db), {
      rideId: 'thunder-loop',
      ts: new Date().toISOString(),
      queueCount: 410,
      entries: 300,
    });
    const res = await request(app).get('/rides').set(GUEST);
    const ride = res.body.find((r: { id: string }) => r.id === 'thunder-loop');
    expect(ride.waitMin).toBe(21); // 410 people at 1200/hr = 20/min
    expect(producer.send).toHaveBeenCalledWith(
      expect.objectContaining({ topic: Topics.WAITS_UPDATED }),
    );
  });

  it('rejects malformed footfall', async () => {
    await expect(
      handleFootfall(deps, throughputCache(db), { rideId: 'thunder-loop', queueCount: -1 }),
    ).rejects.toThrow();
  });

  it('returns ride detail with today trend', async () => {
    const res = await request(app).get('/rides/thunder-loop').set(GUEST);
    expect(res.status).toBe(200);
    expect(res.body.waitMin).toBe(21);
    expect(res.body.trend.today.length).toBeGreaterThan(0);
    expect((await request(app).get('/rides/nope').set(GUEST)).status).toBe(404);
  });

  it('only lets staff change ride status, and validates it', async () => {
    expect(
      (await request(app).patch('/rides/thunder-loop/status').set(GUEST).send({ status: 'PAUSED' }))
        .status,
    ).toBe(403);
    expect(
      (await request(app).patch('/rides/thunder-loop/status').set(STAFF).send({ status: 'BROKEN' }))
        .status,
    ).toBe(400);
    const res = await request(app)
      .patch('/rides/thunder-loop/status')
      .set(STAFF)
      .send({ status: 'PAUSED', reason: 'rain' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'PAUSED', statusReason: 'rain' });
    const list = await request(app).get('/rides').set(GUEST);
    expect(list.body.find((r: { id: string }) => r.id === 'thunder-loop').waitMin).toBeNull();
  });

  it('records a CDC status change in history and clears the live wait', async () => {
    const row = { id: 'thunder-loop', name: 'Thunder Loop', status_reason: 'rain' };
    await handleRideChange(deps, {
      before: { ...row, status: 'OPEN' },
      after: { ...row, status: 'PAUSED' },
      op: 'u',
      source: { lsn: 1, ts_ms: Date.now() },
    });
    expect(await RideStatusHistory.countDocuments({ rideId: 'thunder-loop', to: 'PAUSED' })).toBe(
      1,
    );
    expect(await redis.exists(waitKey('thunder-loop'))).toBe(0);
    // An update that doesn't change status is ignored.
    await handleRideChange(deps, {
      before: { ...row, status: 'PAUSED' },
      after: { ...row, status: 'PAUSED' },
      op: 'u',
      source: { lsn: 2, ts_ms: Date.now() },
    });
    expect(await RideStatusHistory.countDocuments({ rideId: 'thunder-loop' })).toBe(1);
  });
});
