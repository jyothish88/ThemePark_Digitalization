import { createService, requireUser } from '@parkpal/shared';
import { Router } from 'express';
import { createHash } from 'node:crypto';
import helmet from 'helmet';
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
      // Our own redirect: serve-static's would replace the CSP with a bare default-src 'none'.
      app.get('/docs', (req, res, next) => (req.path === '/docs' ? res.redirect(301, '/docs/') : next()));
      app.use('/docs', docsCsp(doc), swaggerUi.serve, swaggerUi.setup(doc, docsOptions(doc)));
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

const docsOptions = (doc: { info: { title: string } }) => ({ customSiteTitle: doc.info.title });

/** Swagger UI page policy: own scripts only, and its one inline <style> allowed by hash instead of 'unsafe-inline' (ZAP 10055). */
function docsCsp(doc: { info: { title: string } }) {
  const html = swaggerUi.generateHTML(doc, docsOptions(doc));
  const hashes = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(
    (m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`,
  );
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", ...hashes],
        // Swagger UI's React sets style attributes; they can't run code, unlike inline <style>/<script>.
        styleSrcAttr: ["'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: true,
  });
}
