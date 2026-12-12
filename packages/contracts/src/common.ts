import { z } from 'zod';

export const Id = z.string().min(1).max(64);
export const Uuid = z.uuid();
export const IsoDateTime = z.iso.datetime();

/** Wait colour bands used across all clients (guide Part E). */
export const WAIT_BANDS = { greenMaxMin: 15, amberMaxMin: 45 } as const;

export const ApiError = z.object({
  code: z.string(),
  message: z.string(),
  traceId: z.string().optional(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof ApiError>;

export const ErrorCodes = {
  VALIDATION: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  SLOT_FULL: 'SLOT_FULL',
  PASS_LIMIT: 'PASS_LIMIT_REACHED',
  RATE_LIMITED: 'RATE_LIMITED',
  UPSTREAM: 'UPSTREAM_UNAVAILABLE',
  INTERNAL: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export const Role = z.enum(['guest', 'staff', 'kitchen', 'admin']);
export type Role = z.infer<typeof Role>;

/** Headers between the BFF and internal services. Services trust user headers only with a valid internal token. */
export const InternalHeaders = {
  TOKEN: 'x-internal-token',
  USER_ID: 'x-user-id',
  USER_ROLE: 'x-user-role',
  REQUEST_ID: 'x-request-id',
  IDEMPOTENCY_KEY: 'idempotency-key',
} as const;
