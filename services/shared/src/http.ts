import CircuitBreaker from 'opossum';
import { ErrorCodes } from '@parkpal/contracts';
import { AppError } from './errors.js';

export interface HttpClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  /** Breaker opens when this % of calls fail within the rolling window. */
  errorThresholdPercentage?: number;
  resetTimeoutMs?: number;
}

/**
 * Service-to-service JSON client: per-call timeout + circuit breaker (guide C3).
 * 4xx responses are passed through as AppError and do not trip the breaker.
 */
export function createHttpClient(opts: HttpClientOptions) {
  const timeoutMs = opts.timeoutMs ?? 800;

  async function call(path: string, init: RequestInit = {}): Promise<unknown> {
    const res = await fetch(new URL(path, opts.baseUrl), {
      ...init,
      headers: { 'content-type': 'application/json', ...init.headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    const body: unknown = text ? JSON.parse(text) : null;
    if (res.status >= 500) throw new Error(`upstream ${res.status} ${path}`);
    if (!res.ok) {
      const e = (body ?? {}) as { code?: string; message?: string };
      const err = new AppError(
        (e.code as never) ?? ErrorCodes.INTERNAL,
        e.message ?? `HTTP ${res.status}`,
      );
      (err as { passthrough?: boolean }).passthrough = true;
      throw err;
    }
    return body;
  }

  const breaker = new CircuitBreaker(call, {
    timeout: false, // the AbortSignal already enforces the timeout
    errorThresholdPercentage: opts.errorThresholdPercentage ?? 50,
    resetTimeout: opts.resetTimeoutMs ?? 10_000,
    volumeThreshold: 5,
    errorFilter: (err: unknown) => Boolean((err as { passthrough?: boolean }).passthrough),
  });

  return {
    breaker,
    async request<T = unknown>(path: string, init?: RequestInit): Promise<T> {
      try {
        return (await breaker.fire(path, init)) as T;
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(ErrorCodes.UPSTREAM, `Upstream unavailable: ${path}`);
      }
    },
  };
}
