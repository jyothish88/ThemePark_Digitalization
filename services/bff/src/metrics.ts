import { metrics, type Counter } from '@opentelemetry/api';

let counter: Counter | undefined;
/** bff_cache_requests_total{cache,result}: HIT/MISS of the per-user response cache (guide C4). Created lazily so a provider registered later is used. */
export function countCache(cache: string, result: 'HIT' | 'MISS') {
  counter ??= metrics
    .getMeter('parkpal-bff')
    .createCounter('bff_cache_requests_total', { description: 'BFF response cache lookups' });
  counter.add(1, { cache, result });
}
