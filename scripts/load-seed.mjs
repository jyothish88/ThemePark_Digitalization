// Load-test data for k6: N unclaimed tickets for today's park day and big pass windows starting now on a few rides.
// Usage: node --env-file=.env scripts/load-seed.mjs [tickets=300]      Remove again: ... scripts/load-seed.mjs --clean
// shortcut: k6 sign-ups (k6-*@load.park) stay in the dev database; reset with `pnpm db:reset` when it matters.
import pg from 'pg';

const RIDES = [
  'crystal-maze',
  'grand-carousel',
  'park-railroad',
  'splash-pad',
  'bouncy-castle-climb',
  'temple-quest',
];
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  if (process.argv.includes('--clean')) {
    await db.query(
      `delete from reservations where slot_id in (select id from pass_slots where capacity = 5000)`,
    );
    const s = await db.query(`delete from pass_slots where capacity = 5000`);
    const t = await db.query(`delete from tickets where code like 'LOAD-%' and user_id is null`);
    process.stdout.write(
      `removed ${s.rowCount} load slots and ${t.rowCount} unclaimed load tickets\n`,
    );
  } else {
    const n = Number(process.argv[2] ?? 300);
    const start = new Date(Date.now() + 5 * 60_000);
    const parkDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: process.env.PARK_TZ ?? 'Asia/Kolkata',
    }).format(start);
    const t = await db.query(
      `insert into tickets (code, wristband_id, park_date, party_size)
       select 'LOAD-' || lpad(i::text, 5, '0'), 'LOADWB-' || lpad(i::text, 5, '0'), $1, 4 from generate_series(1, $2) i
       on conflict do nothing`,
      [parkDay, n],
    );
    // Capacity 5000 marks load-test windows so --clean finds them.
    const s = await db.query(
      `insert into pass_slots (ride_id, window_start, window_end, capacity)
       select r, $1::timestamptz + (h * interval '1 hour'), $1::timestamptz + ((h + 1) * interval '1 hour'), 5000
       from unnest($2::text[]) r, generate_series(0, 2) h`,
      [start.toISOString(), RIDES],
    );
    process.stdout.write(
      `park day ${parkDay}: ${t.rowCount} tickets, ${s.rowCount} pass windows\n`,
    );
  }
} finally {
  await db.end();
}
