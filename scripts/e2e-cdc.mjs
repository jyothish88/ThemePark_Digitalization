// Gate 4: CDC end to end against the real stack (Postgres → Debezium → Kafka → services → BFF → Socket.IO).
// Needs: pnpm infra:up, pnpm topics:create, pnpm cdc:register, pnpm build. Starts and stops the services itself.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { Kafka, logLevel } from 'kafkajs';
import { MongoClient } from 'mongodb';
import pg from 'pg';
import { io } from 'socket.io-client';

const env = process.env;
const LIMIT_MS = 3000;
const RIDE = 'sky-drop';
const root = new URL('..', import.meta.url);
const BFF = `http://localhost:${env.BFF_PORT}`;
const OPS = `http://localhost:${env.OPS_BFF_PORT}`;
const results = [];
const procs = new Map();

function start(name, dir, args = []) {
  const p = spawn(process.execPath, ['--env-file=../../.env', 'dist/index.js', ...args], {
    cwd: new URL(`services/${dir}/`, root),
    env: { ...env, LOG_LEVEL: 'warn', ENFORCE_OPENING_HOURS: 'false' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  p.stderr.on('data', (b) => process.stderr.write(`[${name}] ${b}`));
  procs.set(name, p);
}
async function ready(url) {
  for (let i = 0; i < 60; i++) {
    if ((await fetch(`${url}/readyz`).catch(() => null))?.ok) return;
    await sleep(500);
  }
  throw new Error(`${url} not ready`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}\n`);
}
async function api(base, path, { token, method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    body: body && JSON.stringify(body),
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
      ...headers,
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
/** Resolves with the first event matching `pred`, or rejects after LIMIT_MS. Returns elapsed ms too. */
function waitFor(socket, event, pred) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, h);
      reject(new Error(`no ${event} within ${LIMIT_MS} ms`));
    }, LIMIT_MS);
    const h = (msg) => {
      if (pred(msg)) {
        clearTimeout(timer);
        socket.off(event, h);
        resolve({ msg, ms: Date.now() - t0 });
      }
    };
    socket.on(event, h);
  });
}

const db = new pg.Client({ connectionString: env.DATABASE_URL });
const redis = new Redis(env.REDIS_URL);
const mongo = new MongoClient(env.MONGO_URL);
let socket;
const testSlots = [];
let userId;

try {
  await Promise.all([db.connect(), mongo.connect()]);
  const ports = {
    ride: env.RIDE_SVC_PORT,
    pass: env.PASS_SVC_PORT,
    dining: env.DINING_SVC_PORT,
    notifier: env.NOTIFIER_SVC_PORT,
  };
  for (const [k, port] of Object.entries(ports)) {
    if ((await fetch(`http://localhost:${port}/healthz`).catch(() => null))?.ok)
      throw new Error(`${k}-svc is already running on ${port}; stop it first`);
    start(k, `${k}-svc`);
  }
  start('bff', 'bff');
  start('bff-ops', 'bff', ['--mode=ops']);
  await Promise.all([
    ...Object.values(ports).map((p) => ready(`http://localhost:${p}`)),
    ready(BFF),
    ready(OPS),
  ]);
  await sleep(4000); // consumers join their groups

  // ---- a guest with a ticket and a pass on RIDE in the window happening now ----
  await db.query(`update rides set status = 'OPEN', status_reason = null where id = $1`, [RIDE]);
  const email = `e2e-${randomUUID().slice(0, 8)}@test.park`;
  const { accessToken: guest } = await api(BFF, '/auth/signup', {
    method: 'POST',
    body: { email, password: 'e2e-password-123', displayName: 'E2E' },
  });
  const code = `E2E-${randomUUID().slice(0, 8)}`;
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.PARK_TZ ?? 'Asia/Kolkata',
  }).format(new Date());
  await db.query(
    `insert into tickets (code, wristband_id, park_date, party_size) values ($1, $1, $2, 2)`,
    [code, today],
  );
  const me = await api(BFF, '/tickets/link', {
    token: guest,
    method: 'POST',
    body: { code, wristbandId: code },
  });
  userId = me.id;
  // Two back-to-back windows around now, so the test works at any hour.
  const now = Date.now();
  for (const [from, to] of [
    [-10, 50],
    [50, 110],
  ]) {
    const { rows } = await db.query(
      `insert into pass_slots (ride_id, window_start, window_end, capacity) values ($1, $2, $3, 20) returning id`,
      [RIDE, new Date(now + from * 60_000), new Date(now + to * 60_000)],
    );
    testSlots.push(rows[0].id);
  }
  const pass = await api(BFF, '/passes', {
    token: guest,
    method: 'POST',
    body: { slotId: testSlots[0], partySize: 2 },
    headers: { 'idempotency-key': randomUUID() },
  });

  socket = io(BFF, { path: '/rt', auth: { token: guest }, transports: ['websocket'] });
  await new Promise((r, j) => {
    socket.on('connect', r);
    socket.on('connect_error', j);
  });
  await socket.emitWithAck('subscribe', `ride:${RIDE}`);

  // ---- flow 1: rain pause ----
  await redis.hset(`wait:${RIDE}`, {
    waitMin: '30',
    queueCount: '300',
    ts: new Date().toISOString(),
  });
  const pausedAt = new Date();
  const statusEvt = waitFor(
    socket,
    'ride.status',
    (m) => m.rideId === RIDE && m.status === 'PAUSED',
  );
  const movedEvt = waitFor(socket, 'pass.extended', (m) => m.data?.reservationId === pass.id);
  await db.query(`update rides set status = 'PAUSED', status_reason = 'rain' where id = $1`, [
    RIDE,
  ]);
  const [s, m] = await Promise.allSettled([statusEvt, movedEvt]);
  check(
    'ride.status PAUSED reaches the guest socket within 3 s',
    s.status === 'fulfilled',
    s.status === 'fulfilled' ? `${s.value.ms} ms` : s.reason.message,
  );
  check(
    'pass.extended reaches the guest socket within 3 s',
    m.status === 'fulfilled',
    m.status === 'fulfilled' ? `${m.value.ms} ms: ${m.value.msg.body}` : m.reason.message,
  );
  const {
    rows: [moved],
  } = await db.query(`select slot_id from reservations where id = $1`, [pass.id]);
  check('the pass moved to the next window', moved.slot_id === testSlots[1]);
  const hist = await mongo
    .db()
    .collection('ride_status_history')
    .findOne({ rideId: RIDE, to: 'PAUSED', ts: { $gte: new Date(pausedAt.getTime() - 1000) } });
  check('Mongo ride_status_history row written', Boolean(hist));
  check('Redis wait key invalidated', (await redis.exists(`wait:${RIDE}`)) === 0);

  // ---- flow 3: tray ready ----
  const order = await api(BFF, '/dining/orders', {
    token: guest,
    method: 'POST',
    headers: { 'idempotency-key': randomUUID() },
    body: {
      cafeId: 'dino-diner',
      items: [{ menuItemId: 'dd-trex-burger', qty: 1 }],
      pickupAt: null,
    },
  });
  await socket.emitWithAck('subscribe', `order:${order.id}`);
  const { accessToken: kitchen } = await api(OPS, '/auth/login', {
    method: 'POST',
    body: { email: env.DEMO_KITCHEN_EMAIL, password: env.DEMO_PASSWORD },
  });
  await api(OPS, `/ops/orders/${order.id}/status`, {
    token: kitchen,
    method: 'PATCH',
    body: { status: 'PREPARING' },
  });
  const readyEvt = waitFor(
    socket,
    'order.status',
    (x) => x.orderId === order.id && x.status === 'READY',
  );
  const notifyEvt = waitFor(
    socket,
    'order.status',
    (x) => x.type === 'ORDER_READY' && x.data?.orderId === order.id,
  );
  await api(OPS, `/ops/orders/${order.id}/status`, {
    token: kitchen,
    method: 'PATCH',
    body: { status: 'READY' },
  });
  const [r1, r2] = await Promise.allSettled([readyEvt, notifyEvt]);
  check(
    'order.status READY reaches the guest socket within 3 s',
    r1.status === 'fulfilled',
    r1.status === 'fulfilled'
      ? `${r1.value.ms} ms, window ${r1.value.msg.pickupWindow}`
      : r1.reason.message,
  );
  check(
    '"Your tray is ready" notification within 3 s',
    r2.status === 'fulfilled',
    r2.status === 'fulfilled' ? `${r2.value.ms} ms: ${r2.value.msg.body}` : r2.reason.message,
  );

  // ---- dedupe: kill the notifier, rewind its offsets, restart: nothing is sent twice ----
  await sleep(1500);
  const notes = mongo.db().collection('notifications');
  const before = await notes.countDocuments({ userId });
  let extra = 0;
  socket.on('notification', () => extra++);
  procs.get('notifier').kill('SIGKILL');
  const kafka = new Kafka({
    clientId: 'e2e',
    brokers: env.KAFKA_BROKERS.split(','),
    logLevel: logLevel.NOTHING,
  });
  const admin = kafka.admin();
  await admin.connect();
  for (let i = 0; i < 90; i++) {
    const { groups } = await admin.describeGroups(['notifier-svc']);
    if (groups[0].state === 'Empty' || groups[0].state === 'Dead') break;
    await sleep(1000); // a killed member leaves after its session timeout
  }
  for (const topic of ['pg.public.rides', 'pg.public.reservations', 'pg.public.orders']) {
    const partitions = await admin.fetchTopicOffsetsByTimestamp(topic, pausedAt.getTime() - 5000);
    await admin.setOffsets({ groupId: 'notifier-svc', topic, partitions });
  }
  await admin.disconnect();
  start('notifier', 'notifier-svc');
  await ready(`http://localhost:${env.NOTIFIER_SVC_PORT}`);
  await sleep(8000);
  const after = await notes.countDocuments({ userId });
  check(
    'replayed CDC events after a crash create no duplicate notifications',
    after === before && extra === 0,
    `${before} before, ${after} after, ${extra} re-sent`,
  );
} catch (err) {
  check('run', false, err.message);
} finally {
  socket?.close();
  await db
    .query(`update rides set status = 'OPEN', status_reason = null where id = $1`, [RIDE])
    .catch(() => {});
  if (testSlots.length) {
    await db.query(`delete from reservations where slot_id = any($1)`, [testSlots]).catch(() => {});
    await db.query(`delete from pass_slots where id = any($1)`, [testSlots]).catch(() => {});
  }
  for (const p of procs.values()) p.kill();
  await Promise.allSettled([db.end(), redis.quit(), mongo.close()]);
  const failed = results.filter((r) => !r.ok).length;
  process.stdout.write(`\n${results.length - failed}/${results.length} checks passed\n`);
  process.exit(failed ? 1 : 0);
}
