import { Topics } from '@parkpal/contracts';
import { connectMongo, createDb, disconnectMongo } from '@parkpal/db';
import {
  createKafka,
  createLogger,
  createRedis,
  runConsumer,
  startService,
  heartbeat,
} from '@parkpal/shared';
import mongoose from 'mongoose';
import { createNotifierApp } from './app.js';
import { readEnv } from './env.js';
import { route } from './handlers.js';
import { expoPushSender } from './push.js';

const env = readEnv();
const logger = createLogger(env.SERVICE_NAME, env.LOG_LEVEL);
const { db, pool } = createDb(env.DATABASE_URL);
const redis = createRedis(env.REDIS_URL);
await connectMongo(env.MONGO_URL);
const kafka = createKafka(env.SERVICE_NAME, env.KAFKA_BROKERS);
const producer = kafka.producer();
await producer.connect();

const deps = {
  db,
  logger,
  producer,
  push: expoPushSender(env.EXPO_PUSH_URL, logger),
  timeZone: env.PARK_TZ,
  now: () => new Date(),
};
const stopConsumer = await runConsumer({
  kafka,
  redis,
  logger,
  groupId: 'notifier-svc',
  topics: [Topics.CDC_RIDES, Topics.CDC_RESERVATIONS, Topics.CDC_ORDERS],
  handle: async (topic, value) => void (await route(deps, topic, value)),
});

const app = createNotifierApp({
  db,
  logger,
  internalToken: env.INTERNAL_TOKEN,
  readiness: {
    postgres: () => pool.query('select 1'),
    mongo: async () => mongoose.connection.db?.admin().ping(),
  },
});
heartbeat();
startService(app, env.PORT, logger, async () => {
  await stopConsumer();
  await producer.disconnect();
  await Promise.all([pool.end(), redis.quit(), disconnectMongo()]);
});
