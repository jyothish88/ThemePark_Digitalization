import { BaseEnv, loadEnv } from '@parkpal/shared';
import { z } from 'zod';

export const DiningEnv = BaseEnv.extend({
  DATABASE_URL: z.string().startsWith('postgresql://'),
  MONGO_URL: z.string().startsWith('mongodb://'),
  REDIS_URL: z.string().startsWith('redis://'),
  INTERNAL_TOKEN: z.string().min(32),
  QR_HMAC_SECRET: z.string().min(32),
  PARK_TZ: z.string().default('Asia/Kolkata'),
  /** Set false for evening demos; true in production. */
  ENFORCE_OPENING_HOURS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export const readEnv = () =>
  loadEnv(DiningEnv, {
    ...process.env,
    SERVICE_NAME: 'dining-svc',
    PORT: process.env.DINING_SVC_PORT ?? process.env.PORT,
  });
