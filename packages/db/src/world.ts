import type { ParkConfig } from '@parkpal/park-data';
import { sql } from 'drizzle-orm';
import { MenuDoc } from './mongo.js';
import type { Db } from './pg.js';
import * as s from './schema.js';

/** Upserts zones, rides (reset to OPEN), cafés and menus from the park config. Needs an open Mongo connection. */
export async function seedWorld(db: Db, c: ParkConfig) {
  await db
    .insert(s.zones)
    .values(c.zones.map(({ id, name, color }) => ({ id, name, color })))
    .onConflictDoUpdate({
      target: s.zones.id,
      set: { name: sql`excluded.name`, color: sql`excluded.color` },
    });

  await db
    .insert(s.rides)
    .values(c.rides.map((r) => ({ ...r, status: 'OPEN' as const, statusReason: null })))
    .onConflictDoUpdate({
      target: s.rides.id,
      set: Object.fromEntries(
        [
          'zone_id',
          'name',
          'description',
          'category',
          'min_height_cm',
          'throughput_per_hr',
          'duration_min',
          'thrill_level',
          'rain_sensitive',
          'popularity',
          'x',
          'y',
          'status',
          'status_reason',
        ].map((col) => [col, sql.raw(`excluded.${col}`)]),
      ),
    });

  await db
    .insert(s.cafes)
    .values(c.cafes)
    .onConflictDoUpdate({
      target: s.cafes.id,
      set: Object.fromEntries(
        [
          'zone_id',
          'name',
          'cuisine',
          'x',
          'y',
          'prep_capacity_per_15min',
          'pickup_windows',
          'opens',
          'closes',
        ].map((col) => [col, sql.raw(`excluded.${col}`)]),
      ),
    });

  for (const menu of c.menus) {
    await MenuDoc.updateOne(
      { cafeId: menu.cafeId },
      { $set: { ...menu, updatedAt: new Date() } },
      { upsert: true },
    );
  }
}
