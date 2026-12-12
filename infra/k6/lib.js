// Shared k6 helpers. Each VU is one guest family: signs up once, links ticket LOAD-<vu>, then repeats the scenario.
import http from 'k6/http';
import { check, fail } from 'k6';

export const API = `${__ENV.BFF_URL || 'http://localhost:4000'}/api/v1`;
export const RIDES = [
  'crystal-maze',
  'grand-carousel',
  'park-railroad',
  'splash-pad',
  'bouncy-castle-climb',
  'temple-quest',
];
const PASSWORD = 'k6-load-pass-01'; // test-only account, created by this script
const RUN = __ENV.RUN_ID || String(Date.now()).slice(-6);

// 409 (already booked / pass limit) is a normal answer for a family that keeps trying; don't count it as failed.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 409));

const post = (path, body, token, extra = {}, tag = path) =>
  http.post(`${API}${path}`, JSON.stringify(body), {
    headers: Object.assign(
      { 'content-type': 'application/json' },
      token ? { authorization: `Bearer ${token}` } : {},
      extra,
    ),
    tags: { name: tag },
  });
export const get = (path, token, tag = path) =>
  http.get(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, tags: { name: tag } });

let email = null;
/** First call per VU: sign up and link this VU's load ticket. Later calls reuse the account. */
export function ensureGuest() {
  if (email) return email;
  email = `k6-${RUN}-${__VU}@load.park`;
  const s = post(
    '/auth/signup',
    { email, password: PASSWORD, displayName: `Load ${__VU}` },
    null,
    {},
    'signup',
  );
  if (s.status !== 201) fail(`signup ${s.status}: ${s.body}`);
  const code = String(__VU + Number(__ENV.TICKET_OFFSET || 0)).padStart(5, '0'); // each run needs unclaimed tickets
  const l = post(
    '/tickets/link',
    { code: `LOAD-${code}`, wristbandId: `LOADWB-${code}` },
    s.json('accessToken'),
    {},
    'tickets/link',
  );
  check(l, { 'ticket linked': (r) => r.status === 200 || r.status === 201 });
  return email;
}

let token = null;
/** Signs in once per VU, like a guest who stays signed in; argon2 per request would only load-test hashing. */
export function session() {
  return token || (token = login());
}

export function login() {
  const r = post(
    '/auth/login',
    { email: ensureGuest(), password: PASSWORD },
    null,
    {},
    'auth/login',
  );
  check(r, { 'login 200': (x) => x.status === 200 });
  return r.status === 200 ? r.json('accessToken') : null;
}

export const idempotencyKey = () =>
  `k6-${RUN}-${__VU}-${__ITER}-${Math.floor(Math.random() * 1e9)}`;
export { post };
