import { createHmac, randomUUID } from 'node:crypto';
import {
  canTransitionOrder,
  ErrorCodes,
  type Order,
  type OrderStatus,
  type PlaceOrderRequest,
} from '@parkpal/contracts';
import { MenuDoc, schema, type Db } from '@parkpal/db';
import { AppError, count, type Redis } from '@parkpal/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';

export interface OrderDeps {
  db: Db;
  redis: Redis;
  qrSecret: string;
  timeZone: string;
  enforceHours: boolean;
  now: () => Date;
}

export interface MenuItem {
  id: string;
  name: string;
  priceCents: number;
  prepMin: number;
  veg: boolean;
  allergens: string[];
}
export interface Menu {
  cafeId: string;
  categories: { name: string; items: MenuItem[] }[];
}

const MENU_TTL_S = 600;

/** Menu from Redis (10 min), falling back to Mongo (guide C4 cache-aside). */
export async function getMenu(redis: Redis, cafeId: string): Promise<Menu | null> {
  const key = `menu:${cafeId}`;
  const hit = await redis.get(key);
  count('parkpal.cache.requests', { cache: 'menu', result: hit ? 'HIT' : 'MISS' });
  if (hit) return JSON.parse(hit) as Menu;
  const doc = await MenuDoc.findOne({ cafeId }, { _id: 0, cafeId: 1, categories: 1 }).lean<Menu>();
  if (doc) await redis.set(key, JSON.stringify(doc), 'EX', MENU_TTL_S);
  return doc;
}

/** "HH:MM" in the park's time zone. */
export function parkClock(timeZone: string, at: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

type OrderRow = typeof schema.orders.$inferSelect;
type ItemRow = typeof schema.orderItems.$inferSelect;
export const toOrder = (o: OrderRow, items: ItemRow[]): Order => ({
  id: o.id,
  cafeId: o.cafeId,
  status: o.status,
  totalCents: o.totalCents,
  pickupAt: o.pickupAt?.toISOString() ?? null,
  pickupWindow: o.pickupWindow,
  items: items.map((i) => ({ name: i.name, qty: i.qty, unitCents: i.unitCents })),
});

export async function loadOrder(db: Db, id: string) {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
  if (!o) return null;
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
  return { row: o, order: toOrder(o, items) };
}

/**
 * Place an order. Prices come from the server-side menu, never from the client.
 * Returns `created: false` when the idempotency key was already used by this user (a safe retry).
 */
export async function placeOrder(
  d: OrderDeps,
  userId: string,
  idempotencyKey: string,
  req: PlaceOrderRequest,
): Promise<{ order: Order; created: boolean }> {
  const [existing] = await d.db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.idempotencyKey, idempotencyKey));
  if (existing) {
    if (existing.userId !== userId)
      throw new AppError(ErrorCodes.CONFLICT, 'Idempotency key already used');
    return { order: (await loadOrder(d.db, existing.id))!.order, created: false };
  }

  const [cafe] = await d.db.select().from(schema.cafes).where(eq(schema.cafes.id, req.cafeId));
  if (!cafe) throw new AppError(ErrorCodes.NOT_FOUND, 'Café not found');
  const now = d.now();
  const clock = parkClock(d.timeZone, now);
  if (d.enforceHours && (clock < cafe.opens || clock >= cafe.closes)) {
    throw new AppError(ErrorCodes.CONFLICT, `${cafe.name} is open ${cafe.opens}–${cafe.closes}`);
  }
  if (req.pickupAt) {
    const at = new Date(req.pickupAt);
    if (at.getTime() < now.getTime() - 60_000)
      throw new AppError(ErrorCodes.VALIDATION, 'Pickup time is in the past');
    if (at.getTime() > now.getTime() + 6 * 3_600_000)
      throw new AppError(ErrorCodes.VALIDATION, 'Pickup time is too far ahead');
    if (d.enforceHours && parkClock(d.timeZone, at) >= cafe.closes)
      throw new AppError(ErrorCodes.VALIDATION, `${cafe.name} closes at ${cafe.closes}`);
  }

  const menu = await getMenu(d.redis, cafe.id);
  const byId = new Map(
    menu?.categories.flatMap((c) => c.items.map((i) => [i.id, i] as const)) ?? [],
  );
  const unknown = req.items.filter((i) => !byId.has(i.menuItemId)).map((i) => i.menuItemId);
  if (unknown.length)
    throw new AppError(ErrorCodes.VALIDATION, 'Some items are not on this menu', { unknown });
  // Merge repeated lines so the kitchen sees one line per item.
  const qty = new Map<string, number>();
  for (const i of req.items) qty.set(i.menuItemId, (qty.get(i.menuItemId) ?? 0) + i.qty);
  if ([...qty.values()].some((q) => q > 20))
    throw new AppError(ErrorCodes.VALIDATION, 'At most 20 of one item');
  const lines = [...qty].map(([id, q]) => ({
    menuItemId: id,
    name: byId.get(id)!.name,
    qty: q,
    unitCents: byId.get(id)!.priceCents,
  }));
  const totalCents = lines.reduce((s, l) => s + l.qty * l.unitCents, 0);

  const id = randomUUID();
  const qrToken = `${id}.${createHmac('sha256', d.qrSecret).update(`order:${id}`).digest('base64url').slice(0, 22)}`;
  try {
    await d.db.transaction(async (tx) => {
      await tx.insert(schema.orders).values({
        id,
        userId,
        cafeId: cafe.id,
        pickupAt: req.pickupAt ? new Date(req.pickupAt) : null,
        totalCents,
        idempotencyKey,
        qrToken,
      });
      await tx.insert(schema.orderItems).values(lines.map((l) => ({ ...l, orderId: id })));
    });
  } catch (err) {
    // A concurrent retry with the same key won the race: return its order.
    const e = err as { code?: string; cause?: { code?: string } };
    if (e.code === '23505' || e.cause?.code === '23505')
      return placeOrder(d, userId, idempotencyKey, req);
    throw err;
  }
  return { order: (await loadOrder(d.db, id))!.order, created: true };
}

/**
 * Move an order along the state machine (contracts ORDER_TRANSITIONS).
 * The WHERE status = <from> makes it a compare-and-set, so two kitchen screens can't both advance it.
 */
export async function changeStatus(
  d: OrderDeps,
  orderId: string,
  to: OrderStatus,
  actor: { id: string; role: string },
): Promise<Order> {
  const current = await loadOrder(d.db, orderId);
  if (!current) throw new AppError(ErrorCodes.NOT_FOUND, 'Order not found');
  const from = current.row.status;
  const isStaff = actor.role !== 'guest';
  // Guests may only cancel their own order before the kitchen starts it.
  if (!isStaff && !(to === 'CANCELLED' && from === 'PLACED' && current.row.userId === actor.id)) {
    throw new AppError(ErrorCodes.FORBIDDEN, 'Not allowed');
  }
  if (!canTransitionOrder(from, to))
    throw new AppError(ErrorCodes.CONFLICT, `Can't move an order from ${from} to ${to}`);

  let pickupWindow: number | null = current.row.pickupWindow;
  if (to === 'READY') {
    const [cafe] = await d.db
      .select()
      .from(schema.cafes)
      .where(eq(schema.cafes.id, current.row.cafeId));
    // Spread ready trays across windows: the window with the fewest trays waiting.
    const waiting = await d.db
      .select({ w: schema.orders.pickupWindow, n: sql<number>`count(*)::int` })
      .from(schema.orders)
      .where(and(eq(schema.orders.cafeId, current.row.cafeId), eq(schema.orders.status, 'READY')))
      .groupBy(schema.orders.pickupWindow);
    const load = new Map(waiting.map((w) => [w.w, w.n]));
    pickupWindow = Array.from({ length: cafe!.pickupWindows }, (_, i) => i + 1).sort(
      (a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0) || a - b,
    )[0]!;
  }
  const updated = await d.db
    .update(schema.orders)
    .set({ status: to, pickupWindow })
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, from)))
    .returning({ id: schema.orders.id });
  if (!updated.length)
    throw new AppError(ErrorCodes.CONFLICT, 'Order changed meanwhile. Refresh and try again.');
  return (await loadOrder(d.db, orderId))!.order;
}

/** Live kitchen load per café: how many orders are queued or cooking, and a ready-time estimate. */
export async function cafeLoad(db: Db) {
  const rows = await db
    .select({ cafeId: schema.orders.cafeId, n: sql<number>`count(*)::int` })
    .from(schema.orders)
    .where(inArray(schema.orders.status, ['PLACED', 'PREPARING']))
    .groupBy(schema.orders.cafeId);
  return new Map(rows.map((r) => [r.cafeId, r.n]));
}
