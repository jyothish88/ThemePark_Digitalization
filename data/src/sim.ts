/**
 * Crowd model shared by the seed (history) and the live simulator (guide D2).
 * Keypoints are park-local hours → share of peak crowd.
 */
const CURVE: readonly (readonly [number, number])[] = [
  [9, 0.15],
  [10, 0.75],
  [11, 0.9],
  [12, 0.75],
  [13, 0.55],
  [13.5, 0.6],
  [14.5, 0.9],
  [16, 1],
  [17, 0.95],
  [19, 0.6],
  [21, 0.25],
];

/** Share of peak crowd (0..1) at a park-local hour, linearly interpolated; 0 when closed. */
export function arrivalCurve(hour: number): number {
  if (hour < CURVE[0]![0] || hour > CURVE[CURVE.length - 1]![0]) return 0;
  for (let i = 1; i < CURVE.length; i++) {
    const [h1, v1] = CURVE[i]!;
    const [h0, v0] = CURVE[i - 1]!;
    if (hour <= h1) return v0 + ((v1 - v0) * (hour - h0)) / (h1 - h0);
  }
  return 0;
}

/** Weekends are busier. `isoDate` is YYYY-MM-DD. */
export function dayFactor(isoDate: string): number {
  const dow = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6 ? 1.25 : 0.85;
}

/** People in the standby queue. A popular ride at peak queues about one hour of its own capacity. */
export function queueLength(
  throughputPerHr: number,
  popularity: number,
  crowd: number,
  noise = 1,
): number {
  return Math.max(0, Math.round(throughputPerHr * popularity * crowd * noise));
}

/** Wait (min) = queue length ÷ riders per minute, rounded up (guide C5). */
export function estimateWaitMin(queueCount: number, throughputPerHr: number): number {
  return Math.ceil(queueCount / (throughputPerHr / 60));
}
