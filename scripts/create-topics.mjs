// Creates every Kafka topic with its partition count (guide C5), plus a .dlq twin for each consumed topic. Idempotent.
import { Kafka, logLevel } from 'kafkajs';

const brokers = (process.env.KAFKA_BROKERS ?? 'localhost:19092').split(',');
const TOPICS = [
  'pg.public.rides',
  'pg.public.reservations',
  'pg.public.orders',
  'footfall.raw',
  'waits.updated',
  'notifications.out',
];
const all = [...TOPICS, ...TOPICS.map((t) => `${t}.dlq`)];

const admin = new Kafka({ clientId: 'create-topics', brokers, logLevel: logLevel.NOTHING }).admin();
await admin.connect();
const existing = new Set(await admin.listTopics());
const missing = all.filter((t) => !existing.has(t));
if (missing.length) {
  await admin.createTopics({
    waitForLeaders: true,
    topics: missing.map((topic) => ({
      topic,
      numPartitions: topic.endsWith('.dlq') ? 1 : 3,
      replicationFactor: 1,
    })),
  });
}
await admin.disconnect();
process.stdout.write(
  `topics ok (${missing.length} created, ${all.length - missing.length} existed)\n`,
);
