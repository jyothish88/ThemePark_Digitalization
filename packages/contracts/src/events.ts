import { z } from 'zod';
import { Id, IsoDateTime, Uuid } from './common.js';
import { OrderStatus, PassStatus, RideStatus } from './domain.js';

/** Kafka topic names (guide C5). */
export const Topics = {
  CDC_RIDES: 'pg.public.rides',
  CDC_RESERVATIONS: 'pg.public.reservations',
  CDC_ORDERS: 'pg.public.orders',
  FOOTFALL_RAW: 'footfall.raw',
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

/** Debezium rows after the ExtractNewRecordState SMT (snake_case DB columns). */
export const CdcRideRow = z.object({
  id: z.string(),
  status: RideStatus,
  status_reason: z.string().nullable().optional(),
  __op: z.enum(['c', 'u', 'd', 'r']).optional(),
  __lsn: z.number().optional(),
});
export const CdcReservationRow = z.object({
  id: z.string(),
  ticket_id: z.string(),
  slot_id: z.string(),
  status: PassStatus,
  __op: z.enum(['c', 'u', 'd', 'r']).optional(),
  __lsn: z.number().optional(),
});
export const CdcOrderRow = z.object({
  id: z.string(),
  user_id: z.string(),
  status: OrderStatus,
  pickup_window: z.number().nullable().optional(),
  __op: z.enum(['c', 'u', 'd', 'r']).optional(),
  __lsn: z.number().optional(),
});

export const NotificationType = z.enum(['RIDE_PAUSED', 'RIDE_REOPENED', 'PASS_WINDOW_OPEN', 'PASS_EXTENDED', 'ORDER_READY']);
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
