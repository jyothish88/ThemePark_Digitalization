import { BaseEnv, loadEnv } from '@parkpal/shared';
import { z } from 'zod';

export const RideEnv = BaseEnv.extend({
  DATABASE_URL: z.string().startsWith('postgresql://'),
  MONGO_URL: z.string().startsWith('mongodb://'),
  REDIS_URL: z.string().startsWith('redis://'),
  KAFKA_BROKERS: z.string().transform((s) => s.split(',')),
  INTERNAL_TOKEN: z.string().min(32),
  PARK_TZ: z.string().default('Asia/Kolkata'),
});
export type RideEnv = z.infer<typeof RideEnv>;

export const readEnv = () =>
  loadEnv(RideEnv, {
    ...process.env,
    SERVICE_NAME: 'ride-svc',
    PORT: process.env.RIDE_SVC_PORT ?? process.env.PORT,
  });
