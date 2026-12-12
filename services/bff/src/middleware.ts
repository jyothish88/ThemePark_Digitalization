import { createHash } from 'node:crypto';
import { ErrorCodes, InternalHeaders } from '@parkpal/contracts';
import { schema, type Db } from '@parkpal/db';
import { AppError, type Logger, type Redis } from '@parkpal/shared';
import { and, eq, lt } from 'drizzle-orm';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { RateLimiterRedis } from 'rate-limiter-flexible';
import { countCache } from './metrics.js';

let scale = 1;
/** Set once at start-up from RATE_LIMIT_SCALE (load tests only; checkEnv keeps it 1 in production). */
export const setRateLimitScale = (n: number) => void (scale = n);

/** Redis-backed limiter (guide C6). Answers 429 with Retry-After. */
export function rateLimit(
  redis: Redis,
  name: string,
  points: number,
  durationS: number,
  keyOf: (req: Request) => string,
): RequestHandler {
  const limiter = new RateLimiterRedis({
    storeClient: redis,
    keyPrefix: `rl:${name}`,
    points: points * scale,
    duration: durationS,
    // Fail fast while Redis is down instead of queueing forever (login used to hang).
    rejectIfRedisNotReady: true,
  });
  return async (req, res, next) => {
    try {
      await limiter.consume(keyOf(req));
      next();
    } catch (r) {
      if (r instanceof Error) return next(r); // Redis down: surface as 500 rather than silently allowing
      const ms = (r as { msBeforeNext?: number }).msBeforeNext ?? durationS * 1000;
      res.setHeader('retry-after', String(Math.ceil(ms / 1000)));
      next(new AppError(ErrorCodes.RATE_LIMITED, 'Too many requests. Try again shortly.'));
    }
  };
}
export const byIp = (req: Request) => req.ip ?? 'unknown';
export const byUser = (req: Request) => req.user?.id ?? req.ip ?? 'unknown';

/** Per-user GET cache (guide C4). Sets X-Cache: HIT|MISS. Only 200 JSON responses are stored. */
export function responseCache(redis: Redis, name: string, ttlS: number): RequestHandler {
  return async (req, res, next) => {
    const key = cacheKey(name, req.user?.id ?? 'anon', req.originalUrl);
    const hit = await redis.get(key);
    countCache(name, hit ? 'HIT' : 'MISS');
    if (hit) {
      res.setHeader('x-cache', 'HIT');
      return void res.type('application/json').send(hit);
    }
    res.setHeader('x-cache', 'MISS');
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.statusCode === 200) void redis.set(key, JSON.stringify(body), 'EX', ttlS);
      return json(body);
    };
    next();
  };
}
export const cacheKey = (name: string, userId: string, url = '') =>
  `cache:bff:${name}:${userId}:${createHash('sha1').update(url).digest('hex').slice(0, 12)}`;
/** Drop every cached entry of `name` for one user (after they book or cancel). */
export async function invalidateUserCache(redis: Redis, name: string, userId: string) {
  const keys = await redis.keys(`cache:bff:${name}:${userId}:*`);
  if (keys.length) await redis.del(...keys);
}

/**
 * Idempotency-Key for POSTs that create things (guide C3). The first request stores its response;
 * a retry with the same key and body gets the same response; a different body is a conflict;
 * a retry while the first is still running gets 409. 5xx results are not stored, so they can be retried.
 */
export function idempotency(db: Db, logger: Logger): RequestHandler {
  const K = schema.idempotencyKeys;
  return async (req: Request, res: Response, next: NextFunction) => {
    const raw = req.header(InternalHeaders.IDEMPOTENCY_KEY);
    if (!raw || !/^[A-Za-z0-9_-]{8,128}$/.test(raw)) {
      return next(
        new AppError(
          ErrorCodes.VALIDATION,
          'Send an Idempotency-Key header (8-128 URL-safe characters)',
        ),
      );
    }
    const userId = req.user!.id;
    const key = `${userId}:${req.path}:${raw}`;
    const hash = createHash('sha256')
      .update(JSON.stringify(req.body ?? null))
      .digest('hex');
    const inserted = await db
      .insert(K)
      .values({ key, userId, requestHash: hash })
      .onConflictDoNothing()
      .returning({ key: K.key });
    if (!inserted.length) {
      const [prev] = await db.select().from(K).where(eq(K.key, key));
      if (prev?.requestHash !== hash)
        return next(
          new AppError(
            ErrorCodes.CONFLICT,
            'This Idempotency-Key was used with a different request',
          ),
        );
      if (prev.statusCode === null)
        return next(
          new AppError(ErrorCodes.CONFLICT, 'The original request is still being processed'),
        );
      res.setHeader('idempotent-replay', 'true');
      return void res.status(prev.statusCode).json(prev.response);
    }
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      const save =
        res.statusCode < 500
          ? db.update(K).set({ statusCode: res.statusCode, response: body }).where(eq(K.key, key))
          : db.delete(K).where(eq(K.key, key));
      save.catch((err: unknown) => logger.error({ err }, 'idempotency save failed'));
      return json(body);
    };
    next();
  };
}

/** Housekeeping: keys older than a day are dropped. */
export const purgeIdempotencyKeys = (db: Db) =>
  db
    .delete(schema.idempotencyKeys)
    .where(and(lt(schema.idempotencyKeys.createdAt, new Date(Date.now() - 86_400_000))));

/**
 * Cloudflare Turnstile on booking and ordering (guide C6). Web clients must send a token when a secret
 * is configured. shortcut: native apps are covered by rate limits and per-ticket quotas only; add app
 * attestation (Play Integrity / App Attest) for production.
 */
export function turnstile(secret: string | undefined, logger: Logger): RequestHandler {
  if (!secret) logger.warn('TURNSTILE_SECRET not set: bot check disabled');
  return async (req, _res, next) => {
    if (!secret || req.header('x-client') !== 'web') return next();
    const token = (req.body as { turnstileToken?: unknown } | undefined)?.turnstileToken;
    if (typeof token !== 'string' || !token)
      return next(new AppError(ErrorCodes.VALIDATION, 'Complete the bot check'));
    try {
      const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token, remoteip: req.ip ?? '' }),
        signal: AbortSignal.timeout(3000),
      });
      const out = (await r.json()) as { success?: boolean };
      if (!out.success)
        return next(new AppError(ErrorCodes.FORBIDDEN, 'Bot check failed. Refresh and try again.'));
      next();
    } catch {
      next(new AppError(ErrorCodes.UPSTREAM, 'Bot check is unavailable. Try again.'));
    }
  };
}
