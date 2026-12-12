import { WAIT_BANDS } from '@parkpal/contracts';

export type WaitBand = 'low' | 'mid' | 'high' | 'none';
/** green < 15, amber 15–45, red > 45, grey when paused/closed/unknown (guide Part E). */
export function waitBand(waitMin: number | null, status: string = 'OPEN'): WaitBand {
  if (status !== 'OPEN' || waitMin === null) return 'none';
  if (waitMin < WAIT_BANDS.greenMaxMin) return 'low';
  if (waitMin <= WAIT_BANDS.amberMaxMin) return 'mid';
  return 'high';
}
