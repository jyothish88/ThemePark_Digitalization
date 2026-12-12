import { InternalHeaders, type Ride } from '@parkpal/contracts';
import { loadParkConfig, parkTimeToUtc, parkToday } from '@parkpal/park-data';
import {
  BaseEnv,
  createHttpClient,
  createKafka,
  createLogger,
  loadEnv,
  heartbeat,
  startService,
} from '@parkpal/shared';
import { z } from 'zod';
import { createSimApp, tick } from './app.js';
import { parkHour } from './model.js';

const env = loadEnv(
  BaseEnv.extend({
    KAFKA_BROKERS: z.string().transform((s) => s.split(',')),
    INTERNAL_TOKEN: z.string().min(32),
    RIDE_SVC_URL: z.url(),
    PARK_TZ: z.string().default('Asia/Kolkata'),
    SIM_SPEED: z.coerce.number().min(0).max(120).default(1),
    SIM_TICK_MS: z.coerce.number().int().min(500).default(5000),
  }),
  { ...process.env, SERVICE_NAME: 'simulator', PORT: process.env.SIMULATOR_PORT ?? '4105' },
);
const logger = createLogger(env.SERVICE_NAME, env.LOG_LEVEL);
const kafka = createKafka(env.SERVICE_NAME, env.KAFKA_BROKERS);
const producer = kafka.producer();
await producer.connect();

// Fixed system identity for scenario actions, recorded in ride-svc's logs like any staff change.
const SYSTEM = {
  [InternalHeaders.TOKEN]: env.INTERNAL_TOKEN,
  [InternalHeaders.USER_ID]: '00000000-0000-4000-8000-00000000517e',
  [InternalHeaders.USER_ROLE]: 'staff',
};
const http = createHttpClient({ baseUrl: env.RIDE_SVC_URL, timeoutMs: 2000 });
const rides = {
  list: () => http.request<Ride[]>('/rides', { headers: SYSTEM }),
  setStatus: (id: string, status: 'OPEN' | 'PAUSED', reason: string | null) =>
    http.request(`/rides/${id}/status`, {
      method: 'PATCH',
      headers: SYSTEM,
      body: JSON.stringify({ status, reason }),
    }),
};

// Start at the real time if the park is open, otherwise at 11:00 today so demos always have crowds.
const now = new Date();
const h = parkHour(env.PARK_TZ, now);
const start =
  h >= 9 && h < 21 ? now : parkTimeToUtc(parkToday(env.PARK_TZ, now), '11:00', env.PARK_TZ);
const deps = {
  park: loadParkConfig(),
  logger,
  internalToken: env.INTERNAL_TOKEN,
  timeZone: env.PARK_TZ,
  producer,
  rides,
  state: { simMs: start.getTime(), speed: env.SIM_SPEED, surge: new Map<string, number>() },
};

let running = false;
const timer = setInterval(() => {
  if (running) return; // skip a beat rather than pile up when ride-svc or Kafka is slow
  running = true;
  tick(deps, env.SIM_TICK_MS)
    .then((n) =>
      logger.debug({ readings: n, simTime: new Date(deps.state.simMs).toISOString() }, 'tick'),
    )
    .catch((err: unknown) => logger.warn({ err }, 'tick failed'))
    .finally(() => (running = false));
}, env.SIM_TICK_MS);

heartbeat();
startService(createSimApp(deps), env.PORT, logger, async () => {
  clearInterval(timer);
  await producer.disconnect();
});
