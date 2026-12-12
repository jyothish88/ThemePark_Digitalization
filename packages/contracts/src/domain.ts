import { z } from 'zod';
import { Id, IsoDateTime, Uuid } from './common.js';

export const RideStatus = z.enum(['OPEN', 'PAUSED', 'CLOSED']);
export type RideStatus = z.infer<typeof RideStatus>;

export const RideCategory = z.enum(['thrill', 'family', 'kids', 'water', 'dark', 'show']);

export const Ride = z.object({
  id: Id,
  zoneId: Id,
  name: z.string(),
  category: RideCategory,
  minHeightCm: z.number().int().min(0).max(200),
  throughputPerHr: z.number().int().positive(),
  durationMin: z.number().positive(),
  thrillLevel: z.number().int().min(1).max(5),
  rainSensitive: z.boolean(),
  x: z.number().int().min(0).max(1000),
  y: z.number().int().min(0).max(1000),
  status: RideStatus,
  statusReason: z.string().nullable(),
});
export type Ride = z.infer<typeof Ride>;

/** Explore list item: UI-shaped DTO produced by the BFF aggregator. */
export const RideCard = Ride.pick({
  id: true,
  name: true,
  zoneId: true,
  category: true,
  x: true,
  y: true,
  status: true,
  minHeightCm: true,
}).extend({
  waitMin: z.number().int().min(0).nullable(),
  canRide: z.array(z.string()),
  cannotRide: z.array(z.string()),
  hasPass: z.boolean(),
});
export type RideCard = z.infer<typeof RideCard>;

export const ExploreHome = z.object({
  rides: z.array(RideCard),
  weather: z.object({ rainLikely: z.boolean(), summary: z.string() }).nullable(),
  degraded: z.boolean(),
  generatedAt: IsoDateTime,
});
export type ExploreHome = z.infer<typeof ExploreHome>;

export const FamilyMember = z.object({
  id: Uuid.optional(),
  name: z.string().trim().min(1).max(40),
  heightCm: z.number().int().min(50).max(230),
});
export type FamilyMember = z.infer<typeof FamilyMember>;

export const PassStatus = z.enum(['BOOKED', 'CALLED', 'USED', 'EXPIRED', 'CANCELLED']);
export type PassStatus = z.infer<typeof PassStatus>;

export const Slot = z.object({
  id: Uuid,
  rideId: Id,
  windowStart: IsoDateTime,
  windowEnd: IsoDateTime,
  capacity: z.number().int().positive(),
  remaining: z.number().int().min(0),
});
export type Slot = z.infer<typeof Slot>;

export const BookPassRequest = z.object({
  slotId: Uuid,
  partySize: z.number().int().min(1).max(12),
  turnstileToken: z.string().optional(),
});
export type BookPassRequest = z.infer<typeof BookPassRequest>;

export const Pass = z.object({
  id: Uuid,
  rideId: Id,
  rideName: z.string(),
  windowStart: IsoDateTime,
  windowEnd: IsoDateTime,
  partySize: z.number().int(),
  status: PassStatus,
});
export type Pass = z.infer<typeof Pass>;

export const OrderStatus = z.enum(['PLACED', 'PREPARING', 'READY', 'PICKED_UP', 'CANCELLED']);
export type OrderStatus = z.infer<typeof OrderStatus>;

/** Allowed order transitions: the single source for the dining state machine. */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PLACED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['PICKED_UP'],
  PICKED_UP: [],
  CANCELLED: [],
};
export const canTransitionOrder = (from: OrderStatus, to: OrderStatus): boolean =>
  ORDER_TRANSITIONS[from].includes(to);

export const PlaceOrderRequest = z.object({
  cafeId: Id,
  items: z
    .array(z.object({ menuItemId: Id, qty: z.number().int().min(1).max(20) }))
    .min(1)
    .max(30),
  pickupAt: IsoDateTime.nullable(),
  turnstileToken: z.string().optional(),
});
export type PlaceOrderRequest = z.infer<typeof PlaceOrderRequest>;

export const Order = z.object({
  id: Uuid,
  cafeId: Id,
  status: OrderStatus,
  totalCents: z.number().int().min(0),
  pickupAt: IsoDateTime.nullable(),
  pickupWindow: z.number().int().nullable(),
  items: z.array(
    z.object({ name: z.string(), qty: z.number().int(), unitCents: z.number().int() }),
  ),
});
export type Order = z.infer<typeof Order>;
