import { createDb } from '@parkpal/db';
import { loadParkConfig } from '@parkpal/park-data';
import { createKafka, createLogger, createRedis, heartbeat, startService } from '@parkpal/shared';
import Stripe from 'stripe';
import { createBffApp } from './app.js';
import { createAuth } from './auth.js';
import { createServiceClient } from './clients.js';
import { readEnv } from './env.js';
import { purgeIdempotencyKeys, setRateLimitScale } from './middleware.js';
import { attachRealtime } from './realtime.js';
import { openMeteo } from './weather.js';

const env = readEnv();
setRateLimitScale(env.RATE_LIMIT_SCALE);
const logger = createLogger(env.SERVICE_NAME, env.LOG_LEVEL);
if (env.RATE_LIMIT_SCALE !== 1)
  logger.warn({ scale: env.RATE_LIMIT_SCALE }, 'rate limits relaxed for load testing');
const { db, pool } = createDb(env.DATABASE_URL);
const redis = createRedis(env.REDIS_URL);
const auth = createAuth(env.JWT_ACCESS_SECRET, redis);
const client = (url: string) => createServiceClient(url, env.INTERNAL_TOKEN);
const svc = {
  ride: client(env.RIDE_SVC_URL),
  pass: client(env.PASS_SVC_URL),
  dining: client(env.DINING_SVC_URL),
  notifier: client(env.NOTIFIER_SVC_URL),
};

const app = createBffApp({
  mode: env.BFF_MODE,
  db,
  redis,
  logger,
  auth,
  svc,
  park: loadParkConfig(),
  weather: openMeteo(env.PARK_LAT, env.PARK_LON, redis, logger, env.WEATHER_ENABLED),
  corsOrigins: env.CORS_ORIGINS,
  turnstileSecret: env.TURNSTILE_SECRET,
  stripe: env.STRIPE_SECRET_KEY
    ? { client: new Stripe(env.STRIPE_SECRET_KEY), webhookSecret: env.STRIPE_WEBHOOK_SECRET }
    : undefined,
  timeZone: env.PARK_TZ,
  now: () => new Date(),
  readiness: { postgres: () => pool.query('select 1'), redis: () => redis.ping() },
});

const kafka = createKafka(env.SERVICE_NAME, env.KAFKA_BROKERS);
// Filled once the server is listening; shutdown may run before that.
const rt: { close?: () => Promise<void>; stopConsumer?: () => Promise<void> } = {};
const purge = setInterval(
  () =>
    void purgeIdempotencyKeys(db).catch((err: unknown) =>
      logger.warn({ err }, 'idempotency purge failed'),
    ),
  3_600_000,
);

heartbeat();
const server = startService(app, env.PORT, logger, async () => {
  clearInterval(purge);
  await rt.stopConsumer?.();
  await rt.close?.();
  await Promise.all([pool.end(), redis.quit()]);
});
const realtime = attachRealtime(server, {
  redis,
  auth,
  logger,
  corsOrigins: env.CORS_ORIGINS,
  dining: svc.dining,
});
rt.close = realtime.close;
// One consumer group per BFF mode: the Redis adapter fans each event out to every instance's sockets.
rt.stopConsumer = await realtime.startConsumer(kafka, `${env.SERVICE_NAME}-rt`);
