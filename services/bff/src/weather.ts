import type { Logger, Redis } from '@parkpal/shared';

export interface Weather {
  rainLikely: boolean;
  summary: string;
}

/**
 * Next-hours rain chance from Open-Meteo (free, no key), cached 10 min in Redis.
 * Returns null when disabled or unreachable: the home screen just hides the banner.
 */
export function openMeteo(
  lat: number,
  lon: number,
  redis: Redis,
  logger: Logger,
  enabled: boolean,
) {
  return async (): Promise<Weather | null> => {
    if (!enabled) return null;
    const hit = await redis.get('cache:weather');
    if (hit) return JSON.parse(hit) as Weather;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=precipitation_probability&forecast_hours=3`;
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) throw new Error(`open-meteo ${res.status}`);
      const body = (await res.json()) as { hourly?: { precipitation_probability?: number[] } };
      const max = Math.max(0, ...(body.hourly?.precipitation_probability ?? []));
      const w: Weather = {
        rainLikely: max >= 60,
        summary: max >= 60 ? `Rain likely soon (${max}%)` : `Dry for now (${max}% chance of rain)`,
      };
      await redis.set('cache:weather', JSON.stringify(w), 'EX', 600);
      return w;
    } catch (err) {
      logger.warn({ err }, 'weather unavailable');
      return null;
    }
  };
}
