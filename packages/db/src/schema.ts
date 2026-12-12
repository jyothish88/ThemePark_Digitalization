import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Postgres is the system of record for anything transactional (guide C4).

export const roleEnum = pgEnum('role', ['guest', 'staff', 'kitchen', 'admin']);
export const rideStatusEnum = pgEnum('ride_status', ['OPEN', 'PAUSED', 'CLOSED']);
export const ticketStatusEnum = pgEnum('ticket_status', ['ACTIVE', 'USED', 'VOID']);
export const passStatusEnum = pgEnum('pass_status', [
  'BOOKED',
  'CALLED',
  'USED',
  'EXPIRED',
  'CANCELLED',
]);
export const orderStatusEnum = pgEnum('order_status', [
  'PLACED',
  'PREPARING',
  'READY',
  'PICKED_UP',
  'CANCELLED',
]);
export const paymentStatusEnum = pgEnum('payment_status', [
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'REFUNDED',
]);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull().default('guest'),
  /** { passWindow, rideStatus, orderReady }; null means all on. */
  notificationPrefs: jsonb('notification_prefs').$type<{
    passWindow: boolean;
    rideStatus: boolean;
    orderReady: boolean;
  }>(),
  createdAt: createdAt(),
});

export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    code: text('code').notNull().unique(),
    wristbandId: text('wristband_id').notNull().unique(),
    parkDate: date('park_date').notNull(),
    partySize: integer('party_size').notNull(),
    status: ticketStatusEnum('status').notNull().default('ACTIVE'),
    createdAt: createdAt(),
  },
  (t) => [
    check('tickets_party_size', sql`${t.partySize} between 1 and 12`),
    index('tickets_user_idx').on(t.userId),
  ],
);

export const familyMembers = pgTable(
  'family_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    heightCm: integer('height_cm').notNull(),
  },
  (t) => [
    check('family_height_range', sql`${t.heightCm} between 50 and 230`),
    uniqueIndex('family_user_name_uq').on(t.userId, t.name),
  ],
);

export const zones = pgTable('zones', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),
});

export const rides = pgTable(
  'rides',
  {
    id: text('id').primaryKey(),
    zoneId: text('zone_id')
      .notNull()
      .references(() => zones.id),
    name: text('name').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    minHeightCm: integer('min_height_cm').notNull(),
    throughputPerHr: integer('throughput_per_hr').notNull(),
    durationMin: real('duration_min').notNull(),
    thrillLevel: integer('thrill_level').notNull(),
    rainSensitive: boolean('rain_sensitive').notNull(),
    popularity: real('popularity').notNull(),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    status: rideStatusEnum('status').notNull().default('OPEN'),
    statusReason: text('status_reason'),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('rides_min_height', sql`${t.minHeightCm} between 0 and 200`),
    check('rides_throughput', sql`${t.throughputPerHr} > 0`),
    check('rides_thrill', sql`${t.thrillLevel} between 1 and 5`),
  ],
);

export const passSlots = pgTable(
  'pass_slots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rideId: text('ride_id')
      .notNull()
      .references(() => rides.id),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    windowEnd: timestamp('window_end', { withTimezone: true }).notNull(),
    capacity: integer('capacity').notNull(),
    booked: integer('booked').notNull().default(0),
  },
  (t) => [
    uniqueIndex('pass_slots_ride_window_uq').on(t.rideId, t.windowStart),
    check('pass_slots_window', sql`${t.windowEnd} > ${t.windowStart}`),
    // The DB is the final guard against overbooking, even if Redis drifts.
    check('pass_slots_booked', sql`${t.booked} between 0 and ${t.capacity}`),
  ],
);

export const reservations = pgTable(
  'reservations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => tickets.id),
    slotId: uuid('slot_id')
      .notNull()
      .references(() => passSlots.id),
    // Denormalised from the slot so the "one active pass per ride per day" rule is a single index.
    rideId: text('ride_id')
      .notNull()
      .references(() => rides.id),
    parkDate: date('park_date').notNull(),
    partySize: integer('party_size').notNull(),
    status: passStatusEnum('status').notNull().default('BOOKED'),
    qrToken: text('qr_token').notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('reservations_one_active_per_ride')
      .on(t.ticketId, t.rideId, t.parkDate)
      .where(sql`${t.status} in ('BOOKED', 'CALLED')`),
    index('reservations_slot_idx').on(t.slotId),
    check('reservations_party', sql`${t.partySize} between 1 and 12`),
  ],
);

export const cafes = pgTable('cafes', {
  id: text('id').primaryKey(),
  zoneId: text('zone_id')
    .notNull()
    .references(() => zones.id),
  name: text('name').notNull(),
  cuisine: text('cuisine').notNull(),
  x: integer('x').notNull(),
  y: integer('y').notNull(),
  prepCapacityPer15Min: integer('prep_capacity_per_15min').notNull(),
  pickupWindows: integer('pickup_windows').notNull(),
  opens: text('opens').notNull(),
  closes: text('closes').notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    cafeId: text('cafe_id')
      .notNull()
      .references(() => cafes.id),
    status: orderStatusEnum('status').notNull().default('PLACED'),
    pickupAt: timestamp('pickup_at', { withTimezone: true }),
    pickupWindow: integer('pickup_window'),
    totalCents: integer('total_cents').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    qrToken: text('qr_token').notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('orders_total', sql`${t.totalCents} >= 0`),
    index('orders_cafe_status_idx').on(t.cafeId, t.status),
    index('orders_user_idx').on(t.userId),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    // Snapshot of the menu item at order time; menus live in Mongo and can change.
    menuItemId: text('menu_item_id').notNull(),
    name: text('name').notNull(),
    qty: integer('qty').notNull(),
    unitCents: integer('unit_cents').notNull(),
  },
  (t) => [
    check('order_items_qty', sql`${t.qty} between 1 and 20`),
    index('order_items_order_idx').on(t.orderId),
  ],
);

export const payments = pgTable('payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id),
  provider: text('provider').notNull(),
  providerRef: text('provider_ref').unique(),
  status: paymentStatusEnum('status').notNull().default('PENDING'),
  amountCents: integer('amount_cents').notNull(),
  createdAt: createdAt(),
});

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  userId: uuid('user_id').notNull(),
  requestHash: text('request_hash').notNull(),
  statusCode: integer('status_code'),
  response: jsonb('response'),
  createdAt: createdAt(),
});

/** Tables Debezium streams to Kafka (guide C5). Order matters only for readability. */
export const CDC_TABLES = ['rides', 'reservations', 'orders'] as const;
export const CDC_PUBLICATION = 'parkpal_cdc';

export const pushTokens = pgTable(
  'push_tokens',
  {
    token: text('token').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [index('push_tokens_user_idx').on(t.userId)],
);
