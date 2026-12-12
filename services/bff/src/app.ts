import { createService, requireUser } from '@parkpal/shared';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import type { BffDeps } from './deps.js';
import { authRoutes } from './modules/auth.js';
import { diningRoutes } from './modules/dining.js';
import { exploreRoutes } from './modules/explore.js';
import { meRoutes } from './modules/me.js';
import { opsRoutes } from './modules/ops.js';
import { passRoutes } from './modules/passes.js';
import { buildOpenApi } from './openapi.js';

/**
 * Guest BFF (shell + Explore, Passes, Dining MFEs) or Ops BFF (Ops MFE): one codebase, two deployments (guide C3).
 * Chain: request id + logs → helmet → CORS → JSON → JWT → per-route rate limit / RBAC / validation / cache → handler → errors.
 */
export function createBffApp(d: BffDeps) {
  const doc = buildOpenApi(d.mode);
  return createService({
    name: `bff-${d.mode}`,
    logger: d.logger,
    internalToken: '',
    edge: { corsOrigins: d.corsOrigins },
    readiness: d.readiness,
    routes: (app) => {
      app.get('/openapi.json', (_req, res) => void res.json(doc));
      app.use('/docs', swaggerUi.serve, swaggerUi.setup(doc, { customSiteTitle: doc.info.title }));
      const api = Router();
      api.use(d.auth.authenticate);
      api.use(authRoutes(d));
      // Everything after the auth routes needs a signed-in user, except Stripe's signed webhook.
      api.use((req, _res, next) =>
        next(req.path === '/dining/payments/webhook' ? undefined : void requireUser(req)),
      );
      if (d.mode === 'guest') {
        api.use(meRoutes(d));
        api.use(exploreRoutes(d));
        api.use(passRoutes(d));
        api.use(diningRoutes(d));
      } else {
        api.use((req, _res, next) => next(void requireUser(req, 'staff', 'kitchen', 'admin')));
        api.use(opsRoutes(d));
      }
      app.use('/api/v1', api);
    },
  });
}
