import { ErrorCodes, Id, InternalHeaders, OrderStatus, PlaceOrderRequest } from '@parkpal/contracts';
import { schema } from '@parkpal/db';
import { AppError, createService, requireUser, validate, type Logger } from '@parkpal/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { cafeLoad, changeStatus, getMenu, loadOrder, parkClock, placeOrder, toOrder, type OrderDeps } from './orders.js';

export interface DiningAppDeps extends OrderDeps {
  logger: Logger;
  internalToken: string;
  readiness: Record<string, () => Promise<unknown>>;
}

const IdempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/, 'Idempotency-Key must be 8-128 URL-safe characters');
/** Base prep time added to the queue estimate. */
const BASE_PREP_MIN = 5;

export function createDiningApp(d: DiningAppDeps) {
  const { orders, orderItems, cafes } = schema;

  async function withItems(rows: (typeof orders.$inferSelect)[]) {
    if (!rows.length) return [];
    const items = await d.db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((o) => o.id)));
    return rows.map((o) => toOrder(o, items.filter((i) => i.orderId === o.id)));
  }

  return createService({
    name: 'dining-svc',
    logger: d.logger,
    internalToken: d.internalToken,
    readiness: d.readiness,
    routes: (app) => {
      app.get('/cafes', async (_req, res) => {
        const [rows, load] = await Promise.all([d.db.select().from(cafes).orderBy(asc(cafes.name)), cafeLoad(d.db)]);
        const clock = parkClock(d.timeZone, d.now());
        res.json(
          rows.map((c) => {
            const queued = load.get(c.id) ?? 0;
            const perMin = c.prepCapacityPer15Min / 15;
            const ratio = queued / c.prepCapacityPer15Min;
            return {
              ...c,
              open: clock >= c.opens && clock < c.closes,
              queuedOrders: queued,
              readyInMin: Math.ceil(queued / perMin) + BASE_PREP_MIN,
              busy: ratio < 0.4 ? 'low' : ratio < 0.8 ? 'medium' : 'high',
            };
          }),
        );
      });

      app.get('/cafes/:id/menu', async (req, res) => {
        const menu = await getMenu(d.redis, validate(Id, req.params.id));
        if (!menu) throw new AppError(ErrorCodes.NOT_FOUND, 'Menu not found');
        res.json(menu);
      });

      app.post('/orders', async (req, res) => {
        const user = requireUser(req, 'guest');
        const key = validate(IdempotencyKey, req.header(InternalHeaders.IDEMPOTENCY_KEY));
        const { order, created } = await placeOrder(d, user.id, key, validate(PlaceOrderRequest, req.body));
        res.status(created ? 201 : 200).json(order);
      });

      app.get('/orders', async (req, res) => {
        const user = requireUser(req);
        const rows = await d.db.select().from(orders).where(eq(orders.userId, user.id)).orderBy(desc(orders.createdAt)).limit(50);
        res.json(await withItems(rows));
      });

      app.get('/orders/:id', async (req, res) => {
        const user = requireUser(req);
        const found = await loadOrder(d.db, validate(z.uuid(), req.params.id));
        // Guests see only their own orders; a 404 avoids confirming that someone else's exists.
        if (!found || (user.role === 'guest' && found.row.userId !== user.id)) throw new AppError(ErrorCodes.NOT_FOUND, 'Order not found');
        res.json({ ...found.order, qrToken: user.role === 'guest' ? found.row.qrToken : undefined });
      });

      app.patch('/orders/:id/status', async (req, res) => {
        const user = requireUser(req);
        const { status } = validate(z.object({ status: OrderStatus }), req.body);
        res.json(await changeStatus(d, validate(z.uuid(), req.params.id), status, user));
      });

      // Kitchen board: one café's live orders, oldest first.
      app.get('/kitchen/orders', async (req, res) => {
        requireUser(req, 'kitchen', 'staff', 'admin');
        const q = validate(z.object({ cafeId: Id }), req.query);
        const rows = await d.db
          .select()
          .from(orders)
          .where(and(eq(orders.cafeId, q.cafeId), inArray(orders.status, ['PLACED', 'PREPARING', 'READY'])))
          .orderBy(asc(orders.createdAt));
        res.json(await withItems(rows));
      });
    },
  });
}
