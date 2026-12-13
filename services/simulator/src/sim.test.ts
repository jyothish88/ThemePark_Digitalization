import { loadParkConfig, parkTimeToUtc } from '@parkpal/park-data';
import { createLogger } from '@parkpal/shared';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createSimApp, tick } from './app.js';
import { parkHour, readings } from './model.js';

const park = loadParkConfig();
const TZ = 'Asia/Kolkata';
const TOKEN = 's'.repeat(32);
const state = (hhmm: string) => ({
  simMs: parkTimeToUtc('2030-01-15', hhmm, TZ).getTime(),
  speed: 1,
  surge: new Map<string, number>(),
});
const allOpen = new Set(park.rides.map((r) => r.id));

describe('simulator model', () => {
  it('produces nothing before opening and peaks in the afternoon', () => {
    expect(
      readings(park.rides, allOpen, state('07:00'), TZ, () => 0.5).every((r) => r.queueCount === 0),
    ).toBe(true);
    const sum = (hhmm: string) =>
      readings(park.rides, allOpen, state(hhmm), TZ, () => 0.5).reduce(
        (s, r) => s + r.queueCount,
        0,
      );
    expect(sum('16:00')).toBeGreaterThan(sum('09:30'));
  });
  it('skips closed rides and applies surges', () => {
    const one = park.rides[0]!;
    const s = state('16:00');
    const base = readings(park.rides, new Set([one.id]), s, TZ, () => 0.5);
    expect(base).toHaveLength(1);
    s.surge.set(one.id, 2);
    expect(
      readings(park.rides, new Set([one.id]), s, TZ, () => 0.5)[0]!.queueCount,
    ).toBeGreaterThan(base[0]!.queueCount);
  });
});

describe('simulator app', () => {
  const setStatus = vi.fn(async () => ({}));
  const send = vi.fn(async () => []);
  const deps = {
    park,
    logger: createLogger('sim-test', 'silent'),
    internalToken: TOKEN,
    timeZone: TZ,
    producer: { send },
    rides: {
      list: async () =>
        park.rides.map(
          (r) =>
            ({
              ...r,
              status: r.id === park.rides[0]!.id ? 'PAUSED' : 'OPEN',
              statusReason: null,
            }) as never,
        ),
      setStatus,
    },
    state: state('15:00'),
  };
  const app = createSimApp(deps);
  const h = { 'x-internal-token': TOKEN };

  it('ticks footfall for open rides only and advances the clock by speed', async () => {
    deps.state.speed = 10;
    const before = deps.state.simMs;
    expect(await tick(deps, 5000)).toBe(park.rides.length - 1);
    expect(deps.state.simMs - before).toBe(50_000);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ topic: 'footfall.raw' }));
  });
  it('a sped-up clock skips the closed night to the next 09:00', async () => {
    const saved = { ...deps.state };
    Object.assign(deps.state, state('20:59'), { speed: 10 });
    await tick(deps, 6000); // +60 s → 21:00
    expect(parkHour(TZ, new Date(deps.state.simMs))).toBe(9);
    expect(deps.state.simMs).toBeGreaterThan(saved.simMs);
    Object.assign(deps.state, saved);
  });
  it('rain-storm pauses exactly the rain-sensitive rides', async () => {
    const res = await request(app).post('/scenarios/rain-storm').set(h);
    expect(res.body.paused).toEqual(park.rides.filter((r) => r.rainSensitive).map((r) => r.id));
    expect(setStatus).toHaveBeenCalledWith(res.body.paused[0], 'PAUSED', 'rain');
  });
  it('validates controls and requires the internal token', async () => {
    expect((await request(app).put('/speed').set(h).send({ speed: 500 })).status).toBe(400);
    expect(
      (await request(app).post('/scenarios/surge').set(h).send({ rideId: 'nope', factor: 2 }))
        .status,
    ).toBe(404);
    expect((await request(app).get('/status')).status).toBe(401);
  });
});
