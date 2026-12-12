import { BaseEnv, loadEnv } from '@parkpal/shared';
import { z } from 'zod';

export const PassEnv = BaseEnv.extend({
  DATABASE_URL: z.string().startsWith('postgresql://'),
  REDIS_URL: z.string().startsWith('redis://'),
  KAFKA_BROKERS: z.string().transform((s) => s.split(',')),
  INTERNAL_TOKEN: z.string().min(32),
  QR_HMAC_SECRET: z.string().min(32),
  PARK_TZ: z.string().default('Asia/Kolkata'),
  SCHEDULER_INTERVAL_MS: z.coerce.number().int().min(1000).default(30_000),
});

export const readEnv = () =>
  loadEnv(PassEnv, {
    ...process.env,
    SERVICE_NAME: 'pass-svc',
    PORT: process.env.PASS_SVC_PORT ?? process.env.PORT,
  });
