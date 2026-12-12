import { parkTimeToUtc, type ParkConfig } from '@parkpal/park-data';
import { sql } from 'drizzle-orm';
import type { Db } from './pg.js';
import { passSlots } from './schema.js';

/** Share of each ride's hourly capacity offered as virtual-pass slots. */
export const PASS_SHARE = 0.3;

const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Slot rows for one park day: every `passSlotMinutes` from opening to closing, for every ride. */
export function buildSlotRows(c: ParkConfig, date: string, timeZone: string) {
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number) as [number, number];
    return h * 60 + m;
  };
  const step = c.park.passSlotMinutes;
  const rows = [];
  for (const ride of c.rides) {
    const capacity = Math.max(10, Math.round((ride.throughputPerHr * PASS_SHARE * step) / 60));
    for (let m = toMin(c.park.opens); m + step <= toMin(c.park.closes); m += step) {
      rows.push({
        rideId: ride.id,
        windowStart: parkTimeToUtc(date, hhmm(m), timeZone),
        windowEnd: parkTimeToUtc(date, hhmm(m + step), timeZone),
        capacity,
      });
    }
  }
  return rows;
}

/** Idempotent: existing slots keep their bookings; capacity never drops below what is booked. */
export async function ensureSlots(
  db: Db,
  c: ParkConfig,
  date: string,
  timeZone: string,
): Promise<number> {
  const rows = buildSlotRows(c, date, timeZone);
  await db
    .insert(passSlots)
    .values(rows)
    .onConflictDoUpdate({
      target: [passSlots.rideId, passSlots.windowStart],
      set: { capacity: sql`greatest(excluded.capacity, ${passSlots.booked})` },
    });
  return rows.length;
}
