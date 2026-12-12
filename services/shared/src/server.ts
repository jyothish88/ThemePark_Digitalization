import { randomUUID, timingSafeEqual } from 'node:crypto';
import { gauge } from './metrics.js';
import type { Server } from 'node:http';
import { trace } from '@opentelemetry/api';
import { ErrorCodes, InternalHeaders, Role } from '@parkpal/contracts';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { z } from 'zod';
import { AppError, toApiError } from './errors.js';
import type { Logger } from './logger.js';

export interface RequestUser {
  id: string;
  role: Role;
}
declare module 'express-serve-static-core' {
  interface Request {
    user?: RequestUser;
    /** Unparsed body, kept for webhook signature checks (e.g. Stripe). */
    rawBody?: Buffer;
  }
}

export interface ServiceOptions {
  name: string;
  logger: Logger;
  /** Shared secret the BFF sends on every internal call. Services are never reachable without it. */
  internalToken: string;
  /**
   * Public edge mode (the BFF): no internal token; callers authenticate with their own middleware.
   * `corsOrigins` is the browser origin allow-list.
   */
  edge?: { corsOrigins: string[] };
  /** Dependency checks for /readyz, e.g. { postgres: () => pool.query('select 1') }. */
  readiness: Record<string, () => Promise<unknown>>;
  routes: (app: Express) => void;
}

/** Each readiness check with a 2 s timeout (an ioredis call waits forever while Redis is down). */
export async function runChecks(checks: Record<string, () => Promise<unknown>>) {
  return Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      try {
        await Promise.race([
          check(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000)),
        ]);
        return [name, 'ok'] as const;
      } catch (err) {
        return [name, (err as Error).message] as const;
      }
    }),
  );
}

function dependencyGauge(checks: Record<string, () => Promise<unknown>>) {
  gauge('parkpal.dependency.up', '1 when the dependency answers its readiness check', async () =>
    (await runChecks(checks)).map(([dependency, r]) => [r === 'ok' ? 1 : 0, { dependency }]),
  );
}

const currentTraceId = () => trace.getActiveSpan()?.spanContext().traceId;

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Parse request input or throw a 400 with the Zod issues. */
export function validate<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      'Invalid request',
      r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return r.data;
}

export function requireUser(req: Request, ...roles: Role[]): RequestUser {
  if (!req.user) throw new AppError(ErrorCodes.UNAUTHENTICATED, 'Sign in first');
  if (roles.length && !roles.includes(req.user.role))
    throw new AppError(ErrorCodes.FORBIDDEN, 'Not allowed');
  return req.user;
}

/** These services only answer JSON: nothing may load, embed or submit from a response (ZAP 10055). */
export const API_CSP = {
  defaultSrc: ["'none'"],
  frameAncestors: ["'none'"],
  formAction: ["'none'"],
  baseUri: ["'none'"],
};

/** Standard internal service: health, readiness, internal auth, user context, JSON errors (guide C3, C7). */
export function createService(o: ServiceOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(helmet({ contentSecurityPolicy: { useDefaults: false, directives: API_CSP }, crossOriginEmbedderPolicy: true }));
  app.use((_req, res, next) => {
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });
  app.use(
    pinoHttp({
      logger: o.logger,
      genReqId: (req) =>
        (req.headers[InternalHeaders.REQUEST_ID] as string | undefined) ?? randomUUID(),
      autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/readyz' },
    }),
  );

  app.get('/healthz', (_req, res) => void res.json({ status: 'ok', service: o.name }));
  // The same checks feed parkpal.dependency.up, so a dead Redis or Postgres alerts even with no traffic.
  dependencyGauge(o.readiness);
  app.get('/readyz', async (_req, res) => {
    const results = await runChecks(o.readiness);
    const ok = results.every(([, s]) => s === 'ok');
    res
      .status(ok ? 200 : 503)
      .json({ status: ok ? 'ready' : 'not_ready', checks: Object.fromEntries(results) });
  });

  if (o.edge) {
    const allowed = new Set(o.edge.corsOrigins);
    app.use((req, res, next) => {
      const origin = req.header('origin');
      if (origin && allowed.has(origin)) {
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'Origin');
        res.setHeader(
          'access-control-allow-headers',
          'authorization, content-type, idempotency-key, x-client',
        );
        res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('access-control-expose-headers', 'x-cache, x-request-id, retry-after');
        res.setHeader('access-control-max-age', '600');
      }
      if (req.method === 'OPTIONS')
        return void res.status(origin && allowed.has(origin) ? 204 : 403).end();
      next();
    });
  }
  app.use((req, _res, next) => {
    if (o.edge) return next();
    const token = req.header(InternalHeaders.TOKEN);
    if (!token || !sameSecret(token, o.internalToken))
      return next(new AppError(ErrorCodes.UNAUTHENTICATED, 'Internal token missing or invalid'));
    const id = req.header(InternalHeaders.USER_ID);
    const role = Role.safeParse(req.header(InternalHeaders.USER_ROLE));
    if (id && z.uuid().safeParse(id).success && role.success) req.user = { id, role: role.data };
    next();
  });
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => void ((req as Request).rawBody = buf),
    }),
  );

  o.routes(app);

  app.use((_req, _res, next) => next(new AppError(ErrorCodes.NOT_FOUND, 'Route not found')));
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    // Malformed JSON bodies come from express.json as 400 SyntaxErrors.
    const parsed =
      err instanceof SyntaxError && 'body' in err
        ? new AppError(ErrorCodes.VALIDATION, 'Malformed JSON body')
        : err;
    const { status, body } = toApiError(parsed, currentTraceId());
    if (status >= 500) req.log.error({ err }, 'request failed');
    res.status(status).json(body);
  });
  return app;
}

/** Listen and shut down cleanly on SIGTERM/SIGINT: stop accepting, drain, then close dependencies. */
export function startService(
  app: Express,
  port: number,
  logger: Logger,
  onShutdown: () => Promise<void>,
): Server {
  const server = app.listen(port, () => logger.info({ port }, 'listening'));
  let closing = false;
  const stop = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => {
      onShutdown()
        .catch((err) => logger.error({ err }, 'shutdown error'))
        .finally(() => {
          clearTimeout(force);
          process.exit(0);
        });
    });
  };
  process.once('SIGTERM', () => stop('SIGTERM'));
  process.once('SIGINT', () => stop('SIGINT'));
  return server;
}
