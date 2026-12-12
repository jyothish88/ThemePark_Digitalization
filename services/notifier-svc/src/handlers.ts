import {
  NotificationMessage,
  OrderChange,
  ReservationChange,
  RideChange,
  Topics,
} from '@parkpal/contracts';
import { NotificationDoc, schema, type Db } from '@parkpal/db';
import type { Logger, Producer } from '@parkpal/shared';
import { and, eq, gt, inArray } from 'drizzle-orm';
import {
  notificationId,
  orderReadyMessage,
  passMovedMessage,
  passWindowOpenMessage,
  rideStatusMessage,
} from './messages.js';
import type { PushSender } from './push.js';

export interface NotifierDeps {
  db: Db;
  logger: Logger;
  producer: Pick<Producer, 'send'>;
  push: PushSender;
  timeZone: string;
  now: () => Date;
}

type Draft = Pick<NotificationMessage, 'type' | 'title' | 'body' | 'data'>;

const PREF_FOR: Record<NotificationMessage['type'], 'passWindow' | 'rideStatus' | 'orderReady'> = {
  PASS_WINDOW_OPEN: 'passWindow',
  PASS_EXTENDED: 'passWindow',
  RIDE_PAUSED: 'rideStatus',
  RIDE_REOPENED: 'rideStatus',
  ORDER_READY: 'orderReady',
};

/** Store (idempotently), publish for the realtime gateway, then push unless the user turned that kind off. Returns false for a duplicate. */
export async function deliver(
  d: NotifierDeps,
  userId: string,
  draft: Draft,
  sourceKey: string,
): Promise<boolean> {
  const msg = NotificationMessage.parse({
    ...draft,
    id: notificationId(draft.type, userId, sourceKey),
    userId,
    createdAt: d.now().toISOString(),
  });
  const res = await NotificationDoc.updateOne(
    { _id: msg.id },
    { $setOnInsert: { ...msg, _id: msg.id, createdAt: new Date(msg.createdAt) } },
    { upsert: true },
  );
  if (!res.upsertedCount) return false;
  await d.producer.send({
    topic: Topics.NOTIFICATIONS_OUT,
    messages: [{ key: userId, value: JSON.stringify(msg) }],
  });
  const [user] = await d.db
    .select({ prefs: schema.users.notificationPrefs })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  if (user?.prefs?.[PREF_FOR[msg.type]] === false) return true; // in-app inbox and socket only
  const tokens = await d.db
    .select({ token: schema.pushTokens.token })
    .from(schema.pushTokens)
    .where(eq(schema.pushTokens.userId, userId));
  await d.push(
    tokens.map((t) => ({
      to: t.token,
      title: msg.title,
      body: msg.body,
      data: { ...msg.data, type: msg.type },
    })),
  );
  return true;
}

const sourceOf = (c: { source: { lsn?: number | null; ts_ms: number } }) =>
  `${c.source.lsn ?? 'x'}:${c.source.ts_ms}`;

/** Ride paused or reopened → everyone holding an active pass for it. */
export async function onRideChange(d: NotifierDeps, value: unknown): Promise<number> {
  const c = RideChange.parse(value);
  if (!c.before || !c.after || c.before.status === c.after.status) return 0;
  const to = c.after.status;
  if (to !== 'PAUSED' && !(to === 'OPEN' && c.before.status === 'PAUSED')) return 0;
  const { reservations: r, tickets: t, passSlots: s } = schema;
  const holders = await d.db
    .selectDistinct({ userId: t.userId })
    .from(r)
    .innerJoin(t, eq(t.id, r.ticketId))
    .innerJoin(s, eq(s.id, r.slotId))
    .where(
      and(
        eq(r.rideId, c.after.id),
        inArray(r.status, ['BOOKED', 'CALLED']),
        gt(s.windowEnd, d.now()),
      ),
    );
  const draft = rideStatusMessage(c.after.id, c.after.name, to, c.after.status_reason ?? null);
  let sent = 0;
  for (const h of holders)
    if (h.userId && (await deliver(d, h.userId, draft, `${c.after.id}:${sourceOf(c)}`))) sent++;
  return sent;
}

/** Reservation called (window opening) or moved to another slot. */
export async function onReservationChange(d: NotifierDeps, value: unknown): Promise<number> {
  const c = ReservationChange.parse(value);
  if (!c.before || !c.after) return 0;
  const called = c.before.status === 'BOOKED' && c.after.status === 'CALLED';
  const moved =
    c.before.slot_id !== c.after.slot_id &&
    (c.after.status === 'BOOKED' || c.after.status === 'CALLED');
  if (!called && !moved) return 0;
  const [row] = await d.db
    .select({
      userId: schema.tickets.userId,
      rideName: schema.rides.name,
      start: schema.passSlots.windowStart,
      end: schema.passSlots.windowEnd,
    })
    .from(schema.tickets)
    .innerJoin(schema.passSlots, eq(schema.passSlots.id, c.after.slot_id))
    .innerJoin(schema.rides, eq(schema.rides.id, c.after.ride_id))
    .where(eq(schema.tickets.id, c.after.ticket_id));
  if (!row?.userId) return 0;
  const build = moved ? passMovedMessage : passWindowOpenMessage;
  const draft = build(c.after.id, c.after.ride_id, row.rideName, row.start, row.end, d.timeZone);
  return (await deliver(d, row.userId, draft, `${c.after.id}:${sourceOf(c)}`)) ? 1 : 0;
}

/** Order became READY → "your tray is ready at window N". */
export async function onOrderChange(d: NotifierDeps, value: unknown): Promise<number> {
  const c = OrderChange.parse(value);
  if (!c.after || c.after.status !== 'READY' || c.before?.status === 'READY') return 0;
  const [cafe] = await d.db
    .select({ name: schema.cafes.name })
    .from(schema.cafes)
    .where(eq(schema.cafes.id, c.after.cafe_id));
  const draft = orderReadyMessage(
    c.after.id,
    cafe?.name ?? 'the café',
    c.after.pickup_window ?? null,
  );
  return (await deliver(d, c.after.user_id, draft, `${c.after.id}:READY`)) ? 1 : 0;
}

export function route(d: NotifierDeps, topic: string, value: unknown): Promise<number> {
  if (topic === Topics.CDC_RIDES) return onRideChange(d, value);
  if (topic === Topics.CDC_RESERVATIONS) return onReservationChange(d, value);
  if (topic === Topics.CDC_ORDERS) return onOrderChange(d, value);
  d.logger.warn({ topic }, 'unexpected topic');
  return Promise.resolve(0);
}
