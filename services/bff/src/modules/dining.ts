import {
  ErrorCodes,
  Id,
  InternalHeaders,
  PaymentIntentRequest,
  PlaceOrderRequest,
  type Order,
} from '@parkpal/contracts';
import { AppError, requireUser, validate } from '@parkpal/shared';
import { Router } from 'express';
import { z } from 'zod';
import { reqId, type BffDeps } from '../deps.js';
import { byUser, idempotency, rateLimit, turnstile } from '../middleware.js';

export function diningRoutes(d: BffDeps) {
  const r = Router();
  const ctx = (req: Parameters<typeof requireUser>[0]) => ({
    user: requireUser(req),
    requestId: reqId(req),
  });

  r.get('/dining/cafes', async (req, res) => {
    const q = validate(z.object({ zone: Id.optional() }), req.query);
    const cafes = await d.svc.dining<{ zoneId: string }[]>('/cafes', ctx(req));
    res.json(q.zone ? cafes.filter((c) => c.zoneId === q.zone) : cafes);
  });

  r.get('/dining/cafes/:id/menu', async (req, res) => {
    res.json(
      await d.svc.dining(
        `/cafes/${encodeURIComponent(validate(Id, req.params.id))}/menu`,
        ctx(req),
      ),
    );
  });

  r.post(
    '/dining/orders',
    (req, _res, next) => next(void requireUser(req, 'guest')),
    rateLimit(d.redis, 'order', 10, 60, byUser),
    turnstile(d.turnstileSecret, d.logger),
    idempotency(d.db, d.logger),
    async (req, res) => {
      const body = validate(PlaceOrderRequest, req.body);
      const order = await d.svc.dining<Order>('/orders', {
        ...ctx(req),
        method: 'POST',
        body,
        headers: {
          [InternalHeaders.IDEMPOTENCY_KEY]: req.header(InternalHeaders.IDEMPOTENCY_KEY)!,
        },
      });
      res.status(201).json(order);
    },
  );

  r.get(
    '/dining/orders',
    async (req, res) => void res.json(await d.svc.dining('/orders', ctx(req))),
  );

  r.get('/dining/orders/:id', async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.json(await d.svc.dining(`/orders/${validate(z.uuid(), req.params.id)}`, ctx(req)));
  });

  // ADR 006: payments live at the edge. The amount always comes from dining-svc, never from the client.
  r.post('/dining/payments/intent', async (req, res) => {
    if (!d.stripe)
      throw new AppError(ErrorCodes.UPSTREAM, 'Card payments are not set up. Pay at the counter.');
    const c = ctx(req);
    const { orderId } = validate(PaymentIntentRequest, req.body);
    // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format -- an internal API path from a validated, escaped id, not HTML
    const order = await d.svc.dining<Order>(`/orders/${encodeURIComponent(orderId)}`, c);
    if (order.status === 'CANCELLED')
      throw new AppError(ErrorCodes.CONFLICT, 'This order was cancelled');
    const intent = await d.stripe.client.paymentIntents.create(
      {
        amount: order.totalCents,
        currency: 'inr',
        metadata: { orderId, userId: c.user.id },
        automatic_payment_methods: { enabled: true },
      },
      { idempotencyKey: `order-${orderId}` },
    );
    await d.svc.dining('/payments', {
      ...c,
      method: 'POST',
      body: { orderId, providerRef: intent.id },
    });
    res.json({
      clientSecret: intent.client_secret!,
      amountCents: order.totalCents,
      currency: 'inr',
    });
  });

  // Stripe calls this directly: no user, no JWT. The signature over the raw body is the authentication.
  r.post('/dining/payments/webhook', async (req, res) => {
    const secret = d.stripe?.webhookSecret;
    if (!d.stripe || !secret) throw new AppError(ErrorCodes.NOT_FOUND, 'Route not found');
    let event;
    try {
      event = d.stripe.client.webhooks.constructEvent(
        req.rawBody ?? Buffer.alloc(0),
        req.header('stripe-signature') ?? '',
        secret,
      );
    } catch {
      throw new AppError(ErrorCodes.VALIDATION, 'Invalid signature');
    }
    if (
      event.type === 'payment_intent.succeeded' ||
      event.type === 'payment_intent.payment_failed'
    ) {
      const status = event.type === 'payment_intent.succeeded' ? 'SUCCEEDED' : 'FAILED';
      await d.svc.dining('/payments/result', {
        method: 'POST',
        body: { providerRef: event.data.object.id, status },
      });
    }
    res.json({ received: true });
  });
  return r;
}
