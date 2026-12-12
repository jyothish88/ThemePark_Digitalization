// Opening rush (guide C9): gates open, families sign in, load the home screen and grab virtual passes.
// Run: node --env-file=.env scripts/load-seed.mjs 300 && k6 run infra/k6/opening-rush.js   (BFF with RATE_LIMIT_SCALE=1000)
import { check, sleep } from 'k6';
import { get, idempotencyKey, post, session, RIDES } from './lib.js';

const PEAK = Number(__ENV.VUS || 200);
export const options = {
  scenarios: {
    rush: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: PEAK }, // gates open
        { duration: '3m', target: PEAK }, // sustained rush
        { duration: '30s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  // Guide C9 targets; the same numbers drive the p95 and 5xx alerts.
  thresholds: {
    http_req_failed: ['rate<0.02'],
    'http_req_duration{name:explore/home}': ['p(95)<500'],
    'http_req_duration{name:passes}': ['p(95)<800'],
    checks: ['rate>0.95'],
  },
};

export default function () {
  const token = session();
  if (!token) return sleep(1);
  const home = get('/explore/home', token, 'explore/home');
  check(home, { 'home 200': (r) => r.status === 200 });
  sleep(1 + Math.random() * 2); // looking at the map

  const ride = RIDES[(__VU + __ITER) % RIDES.length];
  const slots = get(`/passes/slots?rideId=${ride}`, token, 'passes/slots');
  const open =
    slots.status === 200
      ? slots.json().filter((s) => s.remaining > 0 && Date.parse(s.windowEnd) > Date.now())
      : [];
  if (open.length) {
    const b = post(
      '/passes',
      { slotId: open[0].id, partySize: 2 },
      token,
      { 'idempotency-key': idempotencyKey() },
      'passes',
    );
    check(b, { 'booked or already has one': (r) => r.status === 201 || r.status === 409 });
  }
  sleep(2 + Math.random() * 3);
}
