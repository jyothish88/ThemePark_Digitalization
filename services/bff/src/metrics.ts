import { count } from '@parkpal/shared';

/** HIT/MISS of the per-user response cache (guide C4), on the same series as the service caches. */
export function countCache(cache: string, result: 'HIT' | 'MISS') {
  count('parkpal.cache.requests', { cache, result });
}
