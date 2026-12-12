import mongoose, { Schema } from 'mongoose';

// Mongo holds high-write, time-ordered and flexible-shape data (guide C4).

const footfallSchema = new Schema(
  {
    ts: { type: Date, required: true },
    rideId: { type: String, required: true },
    queueCount: { type: Number, required: true, min: 0 },
    entries: { type: Number, required: true, min: 0 },
  },
  {
    timeseries: { timeField: 'ts', metaField: 'rideId', granularity: 'minutes' },
    versionKey: false,
  },
);

const waitHistorySchema = new Schema(
  {
    ts: { type: Date, required: true },
    rideId: { type: String, required: true },
    waitMin: { type: Number, required: true, min: 0 },
  },
  {
    timeseries: { timeField: 'ts', metaField: 'rideId', granularity: 'minutes' },
    versionKey: false,
  },
);

const rideStatusHistorySchema = new Schema(
  {
    rideId: { type: String, required: true, index: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    reason: { type: String, default: null },
    actor: { type: String, required: true },
    ts: { type: Date, required: true },
  },
  { versionKey: false },
);
rideStatusHistorySchema.index({ rideId: 1, ts: -1 });

const menuItemSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    priceCents: { type: Number, required: true, min: 1 },
    prepMin: { type: Number, required: true },
    veg: { type: Boolean, required: true },
    allergens: { type: [String], default: [] },
  },
  { _id: false },
);
const menuSchema = new Schema(
  {
    cafeId: { type: String, required: true, unique: true },
    categories: [{ _id: false, name: { type: String, required: true }, items: [menuItemSchema] }],
    updatedAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);
menuSchema.index({ 'categories.items.id': 1 });

const notificationSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    data: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, required: true },
    readAt: { type: Date, default: null },
  },
  { versionKey: false },
);
notificationSchema.index({ userId: 1, createdAt: -1 });

export const Footfall = mongoose.model('Footfall', footfallSchema, 'footfall');
export const WaitHistory = mongoose.model('WaitHistory', waitHistorySchema, 'wait_history');
export const RideStatusHistory = mongoose.model(
  'RideStatusHistory',
  rideStatusHistorySchema,
  'ride_status_history',
);
export const MenuDoc = mongoose.model('Menu', menuSchema, 'menus');
export const NotificationDoc = mongoose.model('Notification', notificationSchema, 'notifications');

const ALL = [Footfall, WaitHistory, RideStatusHistory, MenuDoc, NotificationDoc];

/** Connects and creates collections (time-series ones must exist before the first insert) plus indexes. */
export async function connectMongo(url: string): Promise<typeof mongoose> {
  const conn = await mongoose.connect(url, { serverSelectionTimeoutMS: 5000 });
  for (const model of ALL) {
    await model.createCollection();
    await model.syncIndexes();
  }
  return conn;
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}
