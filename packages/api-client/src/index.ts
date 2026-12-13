import createClient, { type Middleware } from 'openapi-fetch';
import type { paths as GuestPaths } from './generated/guest.js';
import type { paths as OpsPaths } from './generated/ops.js';

export type { GuestPaths, OpsPaths };

export interface ClientOptions {
  /** e.g. http://localhost:4000 */
  baseUrl: string;
  /** Current access token, or null when signed out. */
  getToken: () => string | null | Promise<string | null>;
  /** 'web' makes the BFF expect a Turnstile token on bookings and orders. */
  client?: 'web' | 'ios' | 'android';
  fetch?: typeof fetch;
}

function authMiddleware(o: ClientOptions): Middleware {
  return {
    async onRequest({ request }) {
      const token = await o.getToken();
      if (token) request.headers.set('authorization', `Bearer ${token}`);
      if (o.client) request.headers.set('x-client', o.client);
      return request;
    },
  };
}

/** Typed client for the Guest BFF: paths, params, bodies and responses are checked at compile time. */
export function createGuestClient(o: ClientOptions) {
  const c = createClient<GuestPaths>({ baseUrl: `${o.baseUrl}/api/v1`, fetch: o.fetch });
  c.use(authMiddleware(o));
  return c;
}

/** Typed client for the Ops BFF. */
export function createOpsClient(o: ClientOptions) {
  const c = createClient<OpsPaths>({ baseUrl: `${o.baseUrl}/api/v1`, fetch: o.fetch });
  c.use(authMiddleware(o));
  return c;
}

/** A fresh Idempotency-Key for one user action; reuse it when retrying that same action. */
export const newIdempotencyKey = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  // React Native's Hermes engine has no Web Crypto. The key only has to be unique per action, not secret.
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
