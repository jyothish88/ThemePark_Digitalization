import type { Logger } from '@parkpal/shared';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
}
export type PushSender = (messages: PushMessage[]) => Promise<void>;

/** Only Expo push tokens are accepted; anything else is ignored, never sent. */
export const isExpoToken = (t: string) => /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/.test(t);

/**
 * Expo push API. Push is best effort: failures are logged and never retried as a Kafka failure,
 * because the in-app socket notification is the guaranteed channel (guide Part H).
 */
export function expoPushSender(url: string, logger: Logger): PushSender {
  return async (messages) => {
    const valid = messages.filter((m) => isExpoToken(m.to));
    if (!valid.length) return;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(valid.map((m) => ({ ...m, sound: 'default' }))),
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) logger.warn({ status: res.status }, 'expo push rejected');
    } catch (err) {
      logger.warn({ err }, 'expo push failed');
    }
  };
}
