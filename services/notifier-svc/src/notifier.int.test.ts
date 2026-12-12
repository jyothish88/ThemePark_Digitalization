import { InternalHeaders, Topics } from '@parkpal/contracts';
import {
  NotificationDoc,
  connectMongo,
  createDb,
  disconnectMongo,
  ensureSlots,
  freshTestDatabases,
  loadRootEnv,
  schema,
  seedWorld,
} from '@parkpal/db';
import { loadParkConfig, parkTimeToUtc } from '@parkpal/park-data';
import { createLogger } from '@parkpal/shared';
import { and, asc, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNotifierApp } from './app.js';
import { route } from './handlers.js';
import type { PushMessage } from './push.js';

const TZ = 'Asia/Kolkata';
const DAY = '2030-01-15';
const TOKEN = 't'.repeat(32);

const env = loadRootEnv();
const urls = await freshTestDatabases(env.databaseUrl, env.mongoUrl, 'parkpal_test_notifier');
const { db, pool } = createDb(urls.databaseUrl);
const logger = createLogger('notifier-test', 'silent');
const producer = { send: vi.fn(async () => []) };
const pushed: PushMessage[] = [];
const deps = {
  db,
  logger,
  producer,
  push: async (m: PushMessage[]) => void pushed.push(...m),
  timeZone: TZ,
  now: () => parkTimeToUtc(DAY, '09:05', TZ),
};
const app = createNotifierApp({ db, logger, internalToken: TOKEN, readiness: {} });

let userId = '';
let ticketId = '';
const src = (lsn: number) => ({ lsn, ts_ms: 1 });

beforeAll(async () => {
  await connectMongo(urls.mongoUrl);
  const config = loadParkConfig();
  await seedWorld(db, config);
  await ensureSlots(db, config, DAY, TZ);
  const [u] = await db
    .insert(schema.users)
    .values({ email: 'n@test.park', displayName: 'N', passwordHash: 'x' })
    .returning();
  userId = u!.id;
  const [t] = await db
    .insert(schema.tickets)
    .values({ userId, code: 'N-1', wristbandId: 'WB-N-1', parkDate: DAY, partySize: 2 })
    .returning();
  ticketId = t!.id;
  await db
    .insert(schema.pushTokens)
    .values({ token: 'ExponentPushToken[test123]', userId, platform: 'android' });
});
beforeEach(() => {
  pushed.length = 0;
  producer.send.mockClear();
});
afterAll(async () => {
  await Promise.all([pool.end(), disconnectMongo()]);
});

async function reserve(rideId: string, slotIndex: number) {
  const slots = await db
    .select()
    .from(schema.passSlots)
    .where(eq(schema.passSlots.rideId, rideId))
    .orderBy(asc(schema.passSlots.windowStart));
  const [r] = await db
    .insert(schema.reservations)
    .values({
      ticketId,
      slotId: slots[slotIndex]!.id,
      rideId,
      parkDate: DAY,
      partySize: 2,
      qrToken: `q-${rideId}-${slotIndex}`,
    })
    .returning();
  return { r: r!, slots };
}

describe('notifier', () => {
  it('tells pass holders when their ride pauses, exactly once per change', async () => {
    await reserve('sky-drop', 0);
    const row = { id: 'sky-drop', name: 'Sky Drop', status_reason: 'rain' };
    const change = {
      before: { ...row, status: 'OPEN' },
      after: { ...row, status: 'PAUSED' },
      op: 'u',
      source: src(100),
    };
    expect(await route(deps, Topics.CDC_RIDES, change)).toBe(1);
    expect(pushed[0]).toMatchObject({
      to: 'ExponentPushToken[test123]',
      title: 'Sky Drop is paused',
    });
    expect(producer.send).toHaveBeenCalledWith(
      expect.objectContaining({ topic: Topics.NOTIFICATIONS_OUT }),
    );
    // Redelivery of the same CDC event: no second notification.
    expect(await route(deps, Topics.CDC_RIDES, change)).toBe(0);
    expect(await NotificationDoc.countDocuments({ userId, type: 'RIDE_PAUSED' })).toBe(1);
  });

  it('ignores ride changes that are not a pause or reopen, and rides nobody holds', async () => {
    const row = { id: 'grand-carousel', name: 'Grand Carousel', status_reason: null };
    expect(
      await route(deps, Topics.CDC_RIDES, {
        before: { ...row, status: 'OPEN' },
        after: { ...row, status: 'PAUSED' },
        op: 'u',
        source: src(101),
      }),
    ).toBe(0);
    expect(
      await route(deps, Topics.CDC_RIDES, {
        before: null,
        after: { ...row, status: 'OPEN' },
        op: 'r',
        source: src(102),
      }),
    ).toBe(0);
  });

  it('announces a called window and a moved pass', async () => {
    const { r, slots } = await reserve('log-flume', 0);
    const base = { id: r.id, ticket_id: ticketId, ride_id: 'log-flume', party_size: 2 };
    await route(deps, Topics.CDC_RESERVATIONS, {
      before: { ...base, slot_id: r.slotId, status: 'BOOKED' },
      after: { ...base, slot_id: r.slotId, status: 'CALLED' },
      op: 'u',
      source: src(200),
    });
    expect(pushed.at(-1)).toMatchObject({ title: 'Time for Log Flume' });
    expect(pushed.at(-1)!.body).toContain('09:00–10:00');
    await route(deps, Topics.CDC_RESERVATIONS, {
      before: { ...base, slot_id: r.slotId, status: 'CALLED' },
      after: { ...base, slot_id: slots[1]!.id, status: 'BOOKED' },
      op: 'u',
      source: src(201),
    });
    expect(pushed.at(-1)).toMatchObject({ title: 'Log Flume pass moved' });
    expect(pushed.at(-1)!.body).toContain('10:00–11:00');
  });

  it('says where to pick up a ready order', async () => {
    const o = {
      id: '11111111-1111-4111-8111-111111111111',
      user_id: userId,
      cafe_id: 'dino-diner',
      pickup_window: 2,
    };
    expect(
      await route(deps, Topics.CDC_ORDERS, {
        before: { ...o, status: 'PREPARING' },
        after: { ...o, status: 'READY' },
        op: 'u',
        source: src(300),
      }),
    ).toBe(1);
    expect(pushed.at(-1)!.body).toBe('Pick it up at window 2, Dino Diner.');
    expect(
      await route(deps, Topics.CDC_ORDERS, {
        before: { ...o, status: 'READY' },
        after: { ...o, status: 'PICKED_UP' },
        op: 'u',
        source: src(301),
      }),
    ).toBe(0);
  });

  it('skips the phone push when the user turned that kind off, but still stores it', async () => {
    await db
      .update(schema.users)
      .set({ notificationPrefs: { passWindow: true, rideStatus: true, orderReady: false } })
      .where(eq(schema.users.id, userId));
    const o = {
      id: '22222222-2222-4222-8222-222222222222',
      user_id: userId,
      cafe_id: 'dino-diner',
      pickup_window: 1,
    };
    expect(
      await route(deps, Topics.CDC_ORDERS, {
        before: { ...o, status: 'PREPARING' },
        after: { ...o, status: 'READY' },
        op: 'u',
        source: src(400),
      }),
    ).toBe(1);
    expect(pushed).toHaveLength(0);
    expect(producer.send).toHaveBeenCalledTimes(1);
    await db
      .update(schema.users)
      .set({ notificationPrefs: null })
      .where(eq(schema.users.id, userId));
  });

  it('rejects malformed CDC payloads so they can be dead-lettered', async () => {
    await expect(route(deps, Topics.CDC_ORDERS, { after: { id: 1 } })).rejects.toThrow();
  });

  it('lists a user’s notifications and registers only Expo push tokens', async () => {
    const as = {
      [InternalHeaders.TOKEN]: TOKEN,
      [InternalHeaders.USER_ID]: userId,
      [InternalHeaders.USER_ROLE]: 'guest',
    };
    const list = await request(app).get('/notifications').set(as);
    expect(list.body.length).toBeGreaterThanOrEqual(4);
    expect(list.body[0]).toHaveProperty('id');
    expect(
      (
        await request(app)
          .post('/push-tokens')
          .set(as)
          .send({ token: 'https://evil.example', platform: 'web' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/push-tokens')
          .set(as)
          .send({ token: 'ExponentPushToken[new456]', platform: 'ios' })
      ).status,
    ).toBe(204);
    const rows = await db
      .select()
      .from(schema.pushTokens)
      .where(and(eq(schema.pushTokens.userId, userId), eq(schema.pushTokens.platform, 'ios')));
    expect(rows).toHaveLength(1);
  });
});
