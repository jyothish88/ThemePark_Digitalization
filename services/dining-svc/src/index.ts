import { connectMongo, createDb, disconnectMongo } from '@parkpal/db';
import { createLogger, createRedis, startService } from '@parkpal/shared';
import mongoose from 'mongoose';
import { createDiningApp } from './app.js';
import { readEnv } from './env.js';
import { registerDiningMetrics } from './metrics.js';

const env = readEnv();
const logger = createLogger(env.SERVICE_NAME, env.LOG_LEVEL);
const { db, pool } = createDb(env.DATABASE_URL);
const redis = createRedis(env.REDIS_URL);
await connectMongo(env.MONGO_URL);

const app = createDiningApp({
  db,
  redis,
  logger,
  internalToken: env.INTERNAL_TOKEN,
  qrSecret: env.QR_HMAC_SECRET,
  timeZone: env.PARK_TZ,
  enforceHours: env.ENFORCE_OPENING_HOURS,
  now: () => new Date(),
  readiness: {
    postgres: () => pool.query('select 1'),
    redis: () => redis.ping(),
    mongo: async () => mongoose.connection.db?.admin().ping(),
  },
});
registerDiningMetrics(db, () => new Date());
startService(app, env.PORT, logger, async () => {
  await Promise.all([pool.end(), redis.quit(), disconnectMongo()]);
});
