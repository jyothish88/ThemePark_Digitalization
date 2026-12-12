import type { FootfallEvent } from '@parkpal/contracts';
import {
  arrivalCurve,
  dayFactor,
  parkToday,
  queueLength,
  type RideConfig,
} from '@parkpal/park-data';

export interface SimState {
  /** Simulated time, ms since epoch. */
  simMs: number;
  /** Simulated minutes per real minute. */
  speed: number;
  /** Per-ride crowd multipliers from the "surge" scenario. */
  surge: Map<string, number>;
}

/** Park-local hour as a decimal, e.g. 14.5 for 14:30. */
export function parkHour(timeZone: string, at: Date): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(at)
    .split(':')
    .map(Number);
  return h! + m! / 60;
}

/**
 * One reading per open ride for the simulated moment. Same crowd model as the seeded history (guide D2),
 * so live waits line up with the "typical" trend line. `rand` is injectable for tests.
 */
export function readings(
  rides: RideConfig[],
  open: Set<string>,
  s: SimState,
  timeZone: string,
  rand = Math.random,
): FootfallEvent[] {
  const at = new Date(s.simMs);
  const crowd = arrivalCurve(parkHour(timeZone, at)) * dayFactor(parkToday(timeZone, at));
  return rides
    .filter((r) => open.has(r.id))
    .map((r) => {
      const queueCount = Math.round(
        queueLength(
          r.throughputPerHr,
          r.popularity,
          crowd * (s.surge.get(r.id) ?? 1),
          0.85 + rand() * 0.3,
        ),
      );
      return {
        rideId: r.id,
        ts: at.toISOString(),
        queueCount,
        entries: Math.round((r.throughputPerHr / 60) * (s.speed / 12)),
      };
    });
}
