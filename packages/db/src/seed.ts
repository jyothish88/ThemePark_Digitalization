import { faker } from '@faker-js/faker';
import {
  addDays,
  arrivalCurve,
  dayFactor,
  estimateWaitMin,
  loadParkConfig,
  parkTimeToUtc,
  parkToday,
  queueLength,
  type ParkConfig,
} from '@parkpal/park-data';
import argon2 from 'argon2';
import { count, sql } from 'drizzle-orm';
import { readDbEnv } from './env.js';
import {
  Footfall,
  MenuDoc,
  RideStatusHistory,
  WaitHistory,
  connectMongo,
  disconnectMongo,
} from './mongo.js';
import { createDb, type Db } from './pg.js';
import { ensureSlots } from './slots.js';
import { seedWorld } from './world.js';
import * as s from './schema.js';

/**
 * Idempotent seed (guide D2, prompt Phase 1). Everything is an upsert keyed on a stable natural key,
 * or a delete-then-insert of a fixed date range, so running it twice leaves identical counts.
 */

const HISTORY_DAYS = 30;
const SAMPLE_EVERY_MIN = 15;
const FAMILIES = 50;

const env = readDbEnv();
const config = loadParkConfig();
const today = parkToday(env.PARK_TZ);
faker.seed(env.SEED);

async function seedSlots(db: Db, c: ParkConfig, date: string) {
  await ensureSlots(db, c, date, env.PARK_TZ);
}

async function upsertUser(
  db: Db,
  email: string,
  displayName: string,
  role: 'guest' | 'staff' | 'kitchen' | 'admin',
  passwordHash: string,
) {
  await db
    .insert(s.users)
    .values({ email, displayName, role, passwordHash })
    .onConflictDoNothing({ target: s.users.email });
  const [row] = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(sql`${s.users.email} = ${email}`);
  return row!.id;
}

async function upsertFamily(
  db: Db,
  userId: string,
  n: string,
  date: string,
  members: { name: string; heightCm: number }[],
) {
  await db
    .insert(s.tickets)
    .values({
      userId,
      code: `WV-${date}-${n}`,
      wristbandId: `WB-${date}-${n}`,
      parkDate: date,
      partySize: members.length,
    })
    .onConflictDoNothing({ target: s.tickets.code });
  await db
    .insert(s.familyMembers)
    .values(members.map((m) => ({ ...m, userId })))
    .onConflictDoUpdate({
      target: [s.familyMembers.userId, s.familyMembers.name],
      set: { heightCm: sql`excluded.height_cm` },
    });
}

async function seedPeople(db: Db, date: string) {
  // One hash reused for every demo account: argon2 is deliberately slow.
  const hash = await argon2.hash(env.DEMO_PASSWORD);
  const guest = await upsertUser(db, env.DEMO_GUEST_EMAIL, 'Priya Sharma', 'guest', hash);
  await upsertUser(db, env.DEMO_STAFF_EMAIL, 'Ravi Ops', 'staff', hash);
  await upsertUser(db, env.DEMO_KITCHEN_EMAIL, 'Kitchen Crew', 'kitchen', hash);
  // The demo family covers all three filter states: everyone can ride, some can, nobody small can.
  await upsertFamily(db, guest, '0000', date, [
    { name: 'Priya', heightCm: 163 },
    { name: 'Arjun', heightCm: 178 },
    { name: 'Aarav', heightCm: 112 },
    { name: 'Mira', heightCm: 98 },
  ]);

  for (let i = 1; i <= FAMILIES; i++) {
    const n = String(i).padStart(4, '0');
    const last = faker.person.lastName();
    const adults = faker.number.int({ min: 1, max: 2 });
    const kids = faker.number.int({ min: 0, max: 3 });
    const members = [
      ...Array.from({ length: adults }, (_, k) => ({
        name: `${faker.person.firstName()} ${k}`,
        heightCm: faker.number.int({ min: 150, max: 190 }),
      })),
      ...Array.from({ length: kids }, (_, k) => ({
        name: `${faker.person.firstName()} k${k}`,
        heightCm: faker.number.int({ min: 90, max: 150 }),
      })),
    ];
    const userId = await upsertUser(
      db,
      `family${n}@demo.park`,
      `${members[0]!.name.split(' ')[0]} ${last}`,
      'guest',
      hash,
    );
    await upsertFamily(db, userId, n, date, members);
  }
}

async function seedHistory(c: ParkConfig, date: string) {
  const from = parkTimeToUtc(addDays(date, -HISTORY_DAYS), '00:00', env.PARK_TZ);
  const to = parkTimeToUtc(date, '00:00', env.PARK_TZ);
  await Promise.all([
    Footfall.deleteMany({ ts: { $gte: from, $lt: to } }),
    WaitHistory.deleteMany({ ts: { $gte: from, $lt: to } }),
    RideStatusHistory.deleteMany({ actor: 'seed', ts: { $gte: from, $lt: to } }),
  ]);

  const footfall = [];
  const waits = [];
  const statuses = [];
  const [openH] = c.park.opens.split(':').map(Number) as [number];
  const [closeH] = c.park.closes.split(':').map(Number) as [number];
  for (let d = HISTORY_DAYS; d >= 1; d--) {
    const day = addDays(date, -d);
    const rainy = faker.number.float() < 0.25;
    const rainHour = faker.number.int({ min: 12, max: 17 });
    for (const ride of c.rides) {
      for (let min = openH * 60; min < closeH * 60; min += SAMPLE_EVERY_MIN) {
        const hour = min / 60;
        const paused = rainy && ride.rainSensitive && hour >= rainHour && hour < rainHour + 1;
        const crowd = arrivalCurve(hour) * dayFactor(day);
        const queue = paused
          ? 0
          : queueLength(
              ride.throughputPerHr,
              ride.popularity,
              crowd,
              faker.number.float({ min: 0.9, max: 1.1 }),
            );
        const ts = parkTimeToUtc(
          day,
          `${String(Math.floor(hour)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`,
          env.PARK_TZ,
        );
        footfall.push({
          ts,
          rideId: ride.id,
          queueCount: queue,
          entries: paused ? 0 : Math.round((ride.throughputPerHr * SAMPLE_EVERY_MIN) / 60),
        });
        waits.push({ ts, rideId: ride.id, waitMin: estimateWaitMin(queue, ride.throughputPerHr) });
      }
      if (rainy && ride.rainSensitive) {
        const start = parkTimeToUtc(day, `${rainHour}:00`, env.PARK_TZ);
        statuses.push(
          { rideId: ride.id, from: 'OPEN', to: 'PAUSED', reason: 'rain', actor: 'seed', ts: start },
          {
            rideId: ride.id,
            from: 'PAUSED',
            to: 'OPEN',
            reason: null,
            actor: 'seed',
            ts: new Date(start.getTime() + 3_600_000),
          },
        );
      }
    }
  }
  // ordered:false lets Mongo insert in parallel batches.
  await Footfall.insertMany(footfall, { ordered: false });
  await WaitHistory.insertMany(waits, { ordered: false });
  if (statuses.length) await RideStatusHistory.insertMany(statuses, { ordered: false });
}

export async function counts(db: Db) {
  const pgTables = {
    zones: s.zones,
    rides: s.rides,
    cafes: s.cafes,
    pass_slots: s.passSlots,
    users: s.users,
    tickets: s.tickets,
    family_members: s.familyMembers,
  };
  const out: Record<string, number> = {};
  for (const [name, table] of Object.entries(pgTables)) {
    const [row] = await db.select({ n: count() }).from(table);
    out[`pg.${name}`] = row!.n;
  }
  out['mongo.menus'] = await MenuDoc.countDocuments();
  out['mongo.footfall'] = await Footfall.countDocuments();
  out['mongo.wait_history'] = await WaitHistory.countDocuments();
  out['mongo.ride_status_history'] = await RideStatusHistory.countDocuments();
  return out;
}

const started = Date.now();
const { db, pool } = createDb(env.DATABASE_URL);
try {
  await connectMongo(env.MONGO_URL);
  await seedWorld(db, config);
  await seedSlots(db, config, today);
  await seedPeople(db, today);
  await seedHistory(config, today);
  console.warn(
    `Seeded park day ${today} (${env.PARK_TZ}) in ${((Date.now() - started) / 1000).toFixed(1)}s`,
  );
  console.warn(JSON.stringify(await counts(db), null, 2));
} finally {
  await pool.end();
  await disconnectMongo();
}
