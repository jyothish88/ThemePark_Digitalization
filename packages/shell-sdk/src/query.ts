import { useQuery, type UseQueryOptions } from '@tanstack/react-query';

/** Thrown for non-2xx BFF answers; `code` is the contract error code (e.g. SLOT_FULL). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** Unwrap an openapi-fetch result: data, or an ApiError with the BFF's message. */
export async function unwrap<T>(p: Promise<FetchResult<T>>): Promise<T> {
  const r = await p;
  if (r.response.ok) return r.data as T;
  const e = (r.error ?? {}) as { code?: string; message?: string };
  throw new ApiError(
    r.response.status,
    e.code ?? 'ERROR',
    e.message ?? `Request failed (${r.response.status})`,
  );
}

/** react-query with BFF unwrapping. */
export function useApiQuery<T>(
  key: unknown[],
  fn: () => Promise<FetchResult<T>>,
  opts?: Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<T>({ queryKey: key, queryFn: () => unwrap(fn()), ...opts });
}

export const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong';
