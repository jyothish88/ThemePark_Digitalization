import { ErrorCodes, type ApiError, type ErrorCode } from '@parkpal/contracts';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SLOT_FULL: 409,
  PASS_LIMIT_REACHED: 409,
  RATE_LIMITED: 429,
  UPSTREAM_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = STATUS[code];
  }
}

/** Convert anything thrown into the public error shape. Unknown errors never leak internals. */
export function toApiError(err: unknown, traceId?: string): { status: number; body: ApiError } {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: {
        code: err.code,
        message: err.message,
        traceId,
        ...(err.details !== undefined && { details: err.details }),
      },
    };
  }
  return {
    status: 500,
    body: { code: ErrorCodes.INTERNAL, message: 'Something went wrong', traceId },
  };
}
