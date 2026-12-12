import { BaseEnv, loadEnv } from '@parkpal/shared';
import { z } from 'zod';

const csv = z.string().transform((s) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean),
);

export const BffEnv = BaseEnv.extend({
  BFF_MODE: z.enum(['guest', 'ops']).default('guest'),
  /** Multiplies every rate limit, for load tests from one IP (k6). Must stay 1 in production. */
  RATE_LIMIT_SCALE: z.coerce.number().int().min(1).max(10_000).default(1),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  REDIS_URL: z.string().startsWith('redis://'),
  KAFKA_BROKERS: csv,
  INTERNAL_TOKEN: z.string().min(32),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  RIDE_SVC_URL: z.url(),
  PASS_SVC_URL: z.url(),
  DINING_SVC_URL: z.url(),
  NOTIFIER_SVC_URL: z.url(),
  CORS_ORIGINS: csv.default([
    'http://localhost:8081',
    'http://localhost:19006',
    'http://localhost:3000',
  ]),
  PARK_TZ: z.string().default('Asia/Kolkata'),
  PARK_LAT: z.coerce.number().default(12.97),
  PARK_LON: z.coerce.number().default(77.59),
  WEATHER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  TURNSTILE_SECRET: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  STRIPE_SECRET_KEY: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  STRIPE_WEBHOOK_SECRET: z
    .string()
    .optional()
    .transform((v) => v || undefined),
});
export type BffEnv = z.infer<typeof BffEnv>;

/** Refuse relaxed rate limits outside dev/test, so a load-test setting can't leak into production. */
export function checkEnv(env: BffEnv) {
  if (env.NODE_ENV === 'production' && env.RATE_LIMIT_SCALE !== 1)
    throw new Error('RATE_LIMIT_SCALE must be 1 in production');
  return env;
}

export function readEnv() {
  const mode = process.argv.includes('--mode=ops') ? 'ops' : (process.env.BFF_MODE ?? 'guest');
  const port =
    mode === 'ops'
      ? (process.env.OPS_BFF_PORT ?? '4001')
      : (process.env.BFF_PORT ?? process.env.PORT ?? '4000');
  return checkEnv(
    loadEnv(BffEnv, {
      ...process.env,
      BFF_MODE: mode,
      SERVICE_NAME: `bff-${mode}`,
      PORT: port,
    }),
  );
}
