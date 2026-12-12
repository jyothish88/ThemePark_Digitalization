import type { Redis } from '@parkpal/shared';

export const slotKey = (slotId: string) => `slot:${slotId}:left`;

/**
 * Atomically reserve seats in a slot (guide C4 "slot:{id}:left").
 * The key is initialised from the database on first use, so Redis never needs a separate warm-up.
 * Returns the seats left after reserving, or -1 if there weren't enough.
 */
const RESERVE = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  redis.call('SET', KEYS[1], ARGV[1], 'PXAT', ARGV[3])
end
local left = tonumber(redis.call('GET', KEYS[1]))
local want = tonumber(ARGV[2])
if left < want then return -1 end
return redis.call('DECRBY', KEYS[1], want)
`;

/** Give seats back (cancellation, compensation after a failed DB write). Only if the key still exists. */
const RELEASE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return redis.call('INCRBY', KEYS[1], ARGV[1]) end
return -1
`;

export async function reserveSeats(
  redis: Redis,
  slotId: string,
  remainingInDb: number,
  seats: number,
  expiresAt: Date,
): Promise<number> {
  // Keep the counter a day past the window so late cancellations still reconcile.
  const pxat = expiresAt.getTime() + 86_400_000;
  return Number(await redis.eval(RESERVE, 1, slotKey(slotId), remainingInDb, seats, pxat));
}

export async function releaseSeats(redis: Redis, slotId: string, seats: number): Promise<void> {
  await redis.eval(RELEASE, 1, slotKey(slotId), seats);
}

/** Seats left: the Redis counter if present, else what the database says. */
export async function remainingFor(
  redis: Redis,
  slots: { id: string; capacity: number; booked: number }[],
) {
  if (!slots.length) return [];
  const live = await redis.mget(slots.map((s) => slotKey(s.id)));
  return slots.map((s, i) =>
    live[i] !== null ? Math.max(0, Number(live[i])) : s.capacity - s.booked,
  );
}
