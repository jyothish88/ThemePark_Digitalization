process.env.KAFKAJS_NO_PARTITIONER_WARNING ??= '1';
import { Kafka, logLevel, type Consumer, type Producer } from 'kafkajs';

export function createKafka(clientId: string, brokers: string[]): Kafka {
  return new Kafka({
    clientId,
    brokers,
    logLevel: logLevel.WARN,
    retry: { retries: 8, initialRetryTime: 300 },
  });
}

export interface ProcessOptions {
  retries: number;
  backoffMs: number;
  /** True if this message was already processed successfully. */
  isDone: (dedupeKey: string) => Promise<boolean>;
  /** Called only after success, so a crash mid-handler leads to a retry, never a lost message. */
  markDone: (dedupeKey: string) => Promise<void>;
  sendToDlq: (error: Error) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

export type ProcessOutcome = 'processed' | 'duplicate' | 'dead-lettered';

/**
 * Process one message: dedupe, retry with backoff, then DLQ (guide C5 consumer rules).
 * Pure of Kafka so it can be unit tested; the offset is committed by the caller after this resolves.
 */
export async function processMessage(
  dedupeKey: string,
  handler: () => Promise<void>,
  o: ProcessOptions,
): Promise<ProcessOutcome> {
  if (await o.isDone(dedupeKey)) return 'duplicate';
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let lastErr: Error = new Error('unknown');
  for (let attempt = 0; attempt <= o.retries; attempt++) {
    try {
      await handler();
      await o.markDone(dedupeKey);
      return 'processed';
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < o.retries) await sleep(o.backoffMs * 2 ** attempt);
    }
  }
  await o.sendToDlq(lastErr);
  await o.markDone(dedupeKey);
  return 'dead-lettered';
}

export type { Consumer, Kafka, Producer };
