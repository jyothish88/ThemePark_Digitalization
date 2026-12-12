import { Topics } from '@parkpal/contracts';
import { createDb } from '@parkpal/db';
import { loadParkConfig } from '@parkpal/park-data';
import { createKafka, createLogger, createRedis, runConsumer, startService } from '@parkpal/shared';
import { createPassApp } from './app.js';
import { readEnv } from './env.js';
import { registerPassMetrics } from './metrics.js';
import { handleRidePaused } from './handlers.js';
import { startScheduler } from './scheduler.js';

const env = readEnv();
const logger = createLogger(env.SERVICE_NAME, env.LOG_LEVEL);
const config = loadParkConfig();
const { db, pool } = createDb(env.DATABASE_URL);
const redis = createRedis(env.REDIS_URL);
const now = () => new Date();
registerPassMetrics(db, redis, now);

const kafka = createKafka(env.SERVICE_NAME, env.KAFKA_BROKERS);
const stopConsumer = await runConsumer({
  kafka,
  redis,
  logger,
  groupId: 'pass-svc',
  topics: [Topics.CDC_RIDES],
  handle: async (_topic, value) => void (await handleRidePaused({ db, redis, logger, now }, value)),
});
const stopScheduler = startScheduler({
  db,
  redis,
  logger,
  config,
  timeZone: env.PARK_TZ,
  intervalMs: env.SCHEDULER_INTERVAL_MS,
});

const app = createPassApp({
  db,
  redis,
  logger,
  now,
  qrSecret: env.QR_HMAC_SECRET,
  maxActivePasses: config.park.maxActivePassesPerTicket,
  timeZone: env.PARK_TZ,
  internalToken: env.INTERNAL_TOKEN,
  readiness: { postgres: () => pool.query('select 1'), redis: () => redis.ping() },
});
startService(app, env.PORT, logger, async () => {
  stopScheduler();
  await stopConsumer();
  await Promise.all([pool.end(), redis.quit()]);
});
