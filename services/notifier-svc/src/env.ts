import { BaseEnv, loadEnv } from '@parkpal/shared';
import { z } from 'zod';

export const NotifierEnv = BaseEnv.extend({
  DATABASE_URL: z.string().startsWith('postgresql://'),
  MONGO_URL: z.string().startsWith('mongodb://'),
  REDIS_URL: z.string().startsWith('redis://'),
  KAFKA_BROKERS: z.string().transform((s) => s.split(',')),
  INTERNAL_TOKEN: z.string().min(32),
  PARK_TZ: z.string().default('Asia/Kolkata'),
  EXPO_PUSH_URL: z.url().default('https://exp.host/--/api/v2/push/send'),
});

export const readEnv = () =>
  loadEnv(NotifierEnv, {
    ...process.env,
    SERVICE_NAME: 'notifier-svc',
    PORT: process.env.NOTIFIER_SVC_PORT ?? process.env.PORT,
  });
