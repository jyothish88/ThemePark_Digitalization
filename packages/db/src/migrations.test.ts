import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CDC_PUBLICATION, CDC_TABLES } from './schema.js';

const dir = new URL('../migrations/', import.meta.url);
const sqlText = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(new URL(f, dir), 'utf8'))
  .join('\n');

describe('migrations', () => {
  it('publishes exactly the CDC tables declared in code', () => {
    const m = sqlText.match(new RegExp(`CREATE PUBLICATION ${CDC_PUBLICATION} FOR TABLE ([^;]+);`));
    expect(m, 'publication statement').not.toBeNull();
    const tables = m![1]!
      .split(',')
      .map((t) => t.trim().replace(/"/g, ''))
      .sort();
    expect(tables).toEqual([...CDC_TABLES].sort());
    for (const t of CDC_TABLES)
      expect(sqlText).toContain(`ALTER TABLE "${t}" REPLICA IDENTITY FULL`);
  });

  it('keeps the database-level booking guards', () => {
    expect(sqlText).toContain(
      'CHECK ("pass_slots"."booked" between 0 and "pass_slots"."capacity")',
    );
    expect(sqlText).toMatch(
      /CREATE UNIQUE INDEX "reservations_one_active_per_ride"[^;]+WHERE "reservations"."status" in \('BOOKED', 'CALLED'\)/,
    );
  });
});
