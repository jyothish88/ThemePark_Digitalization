import type { Db } from '@parkpal/db';
import type { ParkConfig } from '@parkpal/park-data';
import type { Logger, Redis } from '@parkpal/shared';
import type Stripe from 'stripe';
import type { Auth } from './auth.js';
import type { ServiceClient, ServiceName } from './clients.js';
import type { Weather } from './weather.js';

export interface BffDeps {
  mode: 'guest' | 'ops';
  db: Db;
  redis: Redis;
  logger: Logger;
  auth: Auth;
  svc: Record<ServiceName, ServiceClient>;
  park: ParkConfig;
  weather: () => Promise<Weather | null>;
  corsOrigins: string[];
  turnstileSecret?: string;
  stripe?: { client: Stripe; webhookSecret?: string };
  timeZone: string;
  now: () => Date;
  readiness: Record<string, () => Promise<unknown>>;
}

/** Request id set by pino-http in the shared service factory; forwarded to services for log correlation. */
export const reqId = (req: object) => String((req as { id?: unknown }).id ?? '');
