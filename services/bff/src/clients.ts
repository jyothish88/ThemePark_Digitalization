import { InternalHeaders } from '@parkpal/contracts';
import { createHttpClient, type RequestUser } from '@parkpal/shared';

export type ServiceName = 'ride' | 'pass' | 'dining' | 'notifier';

export interface CallOptions {
  user?: RequestUser;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  requestId?: string;
}
export type ServiceClient = <T = unknown>(path: string, opts?: CallOptions) => Promise<T>;

/**
 * One client per downstream service: internal token + forwarded user identity on every call,
 * with the shared timeout and circuit breaker (guide C3).
 */
export function createServiceClient(
  baseUrl: string,
  internalToken: string,
  timeoutMs = 800,
): ServiceClient {
  const http = createHttpClient({ baseUrl, timeoutMs });
  return (path, o = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) qs.set(k, String(v));
    const headers: Record<string, string> = {
      [InternalHeaders.TOKEN]: internalToken,
      ...o.headers,
    };
    if (o.user) {
      headers[InternalHeaders.USER_ID] = o.user.id;
      headers[InternalHeaders.USER_ROLE] = o.user.role;
    }
    if (o.requestId) headers[InternalHeaders.REQUEST_ID] = o.requestId;
    return http.request(qs.size ? `${path}?${qs}` : path, {
      method: o.method ?? 'GET',
      headers,
      ...(o.body !== undefined && { body: JSON.stringify(o.body) }),
    });
  };
}
