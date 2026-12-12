// Lunch peak: families browse cafés and place pickup orders; kitchens see the queue build.
// Run: k6 run infra/k6/lunch-peak.js   (needs ENFORCE_OPENING_HOURS=false outside café hours, BFF with RATE_LIMIT_SCALE=1000)
import { check, sleep } from 'k6';
import { get, idempotencyKey, post, session } from './lib.js';

const PEAK = Number(__ENV.VUS || 150);
export const options = {
  scenarios: {
    lunch: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: PEAK,
      maxVUs: PEAK,
      stages: [
        { duration: '1m', target: Math.ceil(PEAK / 5) },
        { duration: '3m', target: Math.ceil(PEAK / 5) },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    'http_req_duration{name:dining/orders}': ['p(95)<800'],
    'http_req_duration{name:dining/menu}': ['p(95)<300'], // cache-aside: mostly Redis hits
    checks: ['rate>0.95'],
  },
};

export default function () {
  const token = session();
  if (!token) return;
  const cafes = get('/dining/cafes', token, 'dining/cafes');
  const all = cafes.status === 200 ? cafes.json() : [];
  // Outside café hours (with ENFORCE_OPENING_HOURS=false) every café reports closed but still takes orders.
  const open = all.some((c) => c.open) ? all.filter((c) => c.open) : all;
  if (!open.length) return;
  const cafe = open[Math.floor(Math.random() * open.length)];
  const menu = get(`/dining/cafes/${cafe.id}/menu`, token, 'dining/menu');
  const items =
    menu.status === 200
      ? menu
          .json('categories')
          .flatMap((c) => c.items)
          .filter((i) => i.available !== false)
      : [];
  if (!items.length) return;
  sleep(1 + Math.random() * 2); // choosing
  const pick = items.slice(0, 1 + Math.floor(Math.random() * Math.min(3, items.length)));
  const o = post(
    '/dining/orders',
    { cafeId: cafe.id, items: pick.map((i) => ({ menuItemId: i.id, qty: 1 })), pickupAt: null },
    token,
    { 'idempotency-key': idempotencyKey() },
    'dining/orders',
  );
  check(o, { 'order placed': (r) => r.status === 201 || r.status === 200 });
}
