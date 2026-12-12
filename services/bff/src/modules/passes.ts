import { BookPassRequest, Id, InternalHeaders } from '@parkpal/contracts';
import { requireUser, validate } from '@parkpal/shared';
import { Router } from 'express';
import { z } from 'zod';
import { reqId, type BffDeps } from '../deps.js';
import { byUser, idempotency, invalidateUserCache, rateLimit, turnstile } from '../middleware.js';

export function passRoutes(d: BffDeps) {
  const r = Router();
  const ctx = (req: Parameters<typeof requireUser>[0]) => ({
    user: requireUser(req),
    requestId: reqId(req),
  });

  r.get('/passes', async (req, res) => void res.json(await d.svc.pass('/passes', ctx(req))));

  r.get('/passes/slots', async (req, res) => {
    const q = validate(z.object({ rideId: Id, date: z.iso.date().optional() }), req.query);
    res.json(await d.svc.pass('/slots', { ...ctx(req), query: q }));
  });

  r.post(
    '/passes',
    (req, _res, next) => next(void requireUser(req, 'guest')),
    rateLimit(d.redis, 'book', 10, 60, byUser),
    turnstile(d.turnstileSecret, d.logger),
    idempotency(d.db, d.logger),
    async (req, res) => {
      const { slotId, partySize } = validate(BookPassRequest, req.body);
      const pass = await d.svc.pass('/passes', {
        ...ctx(req),
        method: 'POST',
        body: { slotId, partySize },
        headers: {
          [InternalHeaders.IDEMPOTENCY_KEY]: req.header(InternalHeaders.IDEMPOTENCY_KEY)!,
        },
      });
      await invalidateUserCache(d.redis, 'home', req.user!.id);
      res.status(201).json(pass);
    },
  );

  r.delete('/passes/:id', async (req, res) => {
    await d.svc.pass(`/passes/${validate(z.uuid(), req.params.id)}`, {
      ...ctx(req),
      method: 'DELETE',
    });
    await invalidateUserCache(d.redis, 'home', req.user!.id);
    res.status(204).end();
  });

  r.get('/passes/:id/qr', async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.json(await d.svc.pass(`/passes/${validate(z.uuid(), req.params.id)}/qr`, ctx(req)));
  });
  return r;
}
