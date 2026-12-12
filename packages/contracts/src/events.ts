import { z } from 'zod';
import { Id, IsoDateTime, Uuid } from './common.js';
import { OrderStatus, PassStatus, RideStatus } from './domain.js';

/** Kafka topic names (guide C5). */
export const Topics = {
  CDC_RIDES: 'pg.public.rides',
  CDC_RESERVATIONS: 'pg.public.reservations',
  CDC_ORDERS: 'pg.public.orders',
  FOOTFALL_RAW: 'footfall.raw',
  WAITS_UPDATED: 'waits.updated',
  NOTIFICATIONS_OUT: 'notifications.out',
} as const;
export const dlq = (topic: string): string => `${topic}.dlq`;

/** Socket.IO event names sent from the BFF to clients. */
export const RealtimeEvents = {
  WAIT_UPDATED: 'wait.updated',
  RIDE_STATUS: 'ride.status',
  PASS_WINDOW_OPEN: 'pass.window.open',
  PASS_EXTENDED: 'pass.extended',
  ORDER_STATUS: 'order.status',
} as const;

export const rooms = {
  ride: (id: string) => `ride:${id}`,
  user: (id: string) => `user:${id}`,
  order: (id: string) => `order:${id}`,
  ops: 'ops',
} as const;

/** Cross-MFE event bus names (front end only; guide C2 rule 3). */
export const BusEvents = {
  PASS_BOOKED: 'pass:booked',
  ORDER_READY: 'order:ready',
  RIDE_PAUSED: 'ride:paused',
} as const;

export const FootfallEvent = z.object({
  rideId: Id,
  ts: IsoDateTime,
  queueCount: z.number().int().min(0),
  entries: z.number().int().min(0),
});
export type FootfallEvent = z.infer<typeof FootfallEvent>;

/**
 * Debezium change event (JSON converter, schemas disabled). We keep the full envelope rather than unwrapping,
 * because consumers need `before` to tell a status change from any other update.
 * Rows are loose: only the columns consumers read are declared.
 */
export const cdcEnvelope = <T extends z.ZodType>(row: T) =>
  z.looseObject({
    before: row.nullable(),
    after: row.nullable(),
    op: z.enum(['c', 'u', 'd', 'r', 't', 'm']),
    source: z.looseObject({ lsn: z.number().nullable().optional(), ts_ms: z.number() }),
  });

export const CdcRideRow = z.looseObject({
  id: z.string(),
  name: z.string(),
  status: RideStatus,
  status_reason: z.string().nullable().optional(),
});
export const CdcReservationRow = z.looseObject({
  id: z.string(),
  ticket_id: z.string(),
  slot_id: z.string(),
  ride_id: z.string(),
  status: PassStatus,
  party_size: z.number(),
});
export const CdcOrderRow = z.looseObject({
  id: z.string(),
  user_id: z.string(),
  cafe_id: z.string(),
  status: OrderStatus,
  pickup_window: z.number().nullable().optional(),
});
export const RideChange = cdcEnvelope(CdcRideRow);
export const ReservationChange = cdcEnvelope(CdcReservationRow);
export const OrderChange = cdcEnvelope(CdcOrderRow);
export type RideChange = z.infer<typeof RideChange>;
export type ReservationChange = z.infer<typeof ReservationChange>;
export type OrderChange = z.infer<typeof OrderChange>;

export const NotificationType = z.enum([
  'RIDE_PAUSED',
  'RIDE_REOPENED',
  'PASS_WINDOW_OPEN',
  'PASS_EXTENDED',
  'ORDER_READY',
]);
export const NotificationMessage = z.object({
  id: Uuid,
  userId: Uuid,
  type: NotificationType,
  title: z.string(),
  body: z.string(),
  data: z.record(z.string(), z.unknown()),
  createdAt: IsoDateTime,
});
export type NotificationMessage = z.infer<typeof NotificationMessage>;

export const WaitUpdate = z.object({
  rideId: Id,
  waitMin: z.number().int().min(0),
  queueCount: z.number().int().min(0),
  ts: IsoDateTime,
});
export type WaitUpdate = z.infer<typeof WaitUpdate>;
