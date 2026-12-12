import { Topics } from '@parkpal/contracts';
import { connectMongo, createDb, disconnectMongo } from '@parkpal/db';
import { createKafka, createLogger, createRedis, runConsumer, startService } from '@parkpal/shared';
import mongoose from 'mongoose';
import { createRideApp } from './app.js';
import { readEnv } from './env.js';
import { registerRideMetrics } from './metrics.js';
import { handleFootfall, handleRideChange, throughputCache } from './handlers.js';

const env = readEnv();
const logger = createLogger(env.SERVICE_NAME, env.LOG_LEVEL);
const { db, pool } = createDb(env.DATABASE_URL);
const redis = createRedis(env.REDIS_URL);
await connectMongo(env.MONGO_URL);
const kafka = createKafka(env.SERVICE_NAME, env.KAFKA_BROKERS);
const producer = kafka.producer();
await producer.connect();

const deps = { db, redis, logger, producer };
const stopConsumer = await runConsumer({
  kafka,
  redis,
  logger,
  groupId: 'ride-svc',
  topics: [Topics.FOOTFALL_RAW, Topics.CDC_RIDES],
  handle: (topic, value) =>
    topic === Topics.FOOTFALL_RAW
      ? handleFootfall(deps, throughput, value)
      : handleRideChange(deps, value),
});
const throughput = throughputCache(db);

const app = createRideApp({
  db,
  redis,
  logger,
  internalToken: env.INTERNAL_TOKEN,
  timeZone: env.PARK_TZ,
  readiness: {
    postgres: () => pool.query('select 1'),
    redis: () => redis.ping(),
    mongo: async () => mongoose.connection.db?.admin().ping(),
  },
});
registerRideMetrics(db, redis, process.env.KAFKA_CONNECT_URL ?? 'http://localhost:8083');
startService(app, env.PORT, logger, async () => {
  await stopConsumer();
  await producer.disconnect();
  await Promise.all([pool.end(), redis.quit(), disconnectMongo()]);
});
