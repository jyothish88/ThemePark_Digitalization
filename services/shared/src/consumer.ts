import type { Kafka } from 'kafkajs';
import { dlq } from '@parkpal/contracts';
import { processMessage } from './kafka.js';
import type { Logger } from './logger.js';
import { count, recordLag } from './metrics.js';
import type { Redis } from './redis.js';

export interface ConsumerOptions {
  kafka: Kafka;
  redis: Redis;
  logger: Logger;
  groupId: string;
  topics: string[];
  /** Parse + handle one message value. Throwing triggers retry, then DLQ. */
  handle: (topic: string, value: unknown, key: string | null) => Promise<void>;
  retries?: number;
}

/**
 * Kafka consumer with the guide C5 rules: dedupe on topic/partition/offset (a redelivered offset is skipped once done),
 * retry with backoff, then dead-letter. kafkajs commits the offset only after eachMessage resolves.
 */
export async function runConsumer(o: ConsumerOptions): Promise<() => Promise<void>> {
  const consumer = o.kafka.consumer({ groupId: o.groupId });
  const producer = o.kafka.producer();
  await Promise.all([consumer.connect(), producer.connect()]);
  for (const topic of o.topics) await consumer.subscribe({ topic, fromBeginning: false });
  consumer.on(consumer.events.END_BATCH_PROCESS, ({ payload }) =>
    recordLag(o.groupId, payload.topic, payload.partition, Number(payload.offsetLag)),
  );
  await consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      const key = `done:${o.groupId}:${topic}:${partition}:${message.offset}`;
      const raw = message.value?.toString() ?? 'null';
      const outcome = await processMessage(
        key,
        async () => o.handle(topic, JSON.parse(raw), message.key?.toString() ?? null),
        {
          retries: o.retries ?? 3,
          backoffMs: 200,
          isDone: async (k) => (await o.redis.exists(k)) === 1,
          markDone: async (k) => void (await o.redis.set(k, '1', 'EX', 7 * 24 * 3600)),
          sendToDlq: async (error) => {
            count('parkpal.kafka.dlq', { group: o.groupId, topic });
            o.logger.error(
              { err: error, topic, partition, offset: message.offset },
              'message dead-lettered',
            );
            await producer.send({
              topic: dlq(topic),
              messages: [
                {
                  key: message.key,
                  value: message.value,
                  headers: {
                    error: error.message.slice(0, 500),
                    source: `${topic}/${partition}/${message.offset}`,
                  },
                },
              ],
            });
          },
        },
      );
      count('parkpal.kafka.messages', { group: o.groupId, topic, outcome });
      if (outcome !== 'processed')
        o.logger.debug({ topic, offset: message.offset, outcome }, 'message skipped');
    },
  });
  return async () => {
    await consumer.disconnect();
    await producer.disconnect();
  };
}
