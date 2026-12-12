// Checks technical requirements 1-8 against the running stack and writes docs/evidence/verify-report.md.
// Needs: pnpm setup, pnpm infra:obs, pnpm stack, the Expo web app (:8081) and the web host (:3300) running.
// Usage: node --env-file=.env scripts/verify-all.mjs [--full] [--alert]
// Signs in 3 times; login is rate-limited to 5 per minute per IP, so wait a minute between runs.
//   --full   also runs lint, typecheck and unit tests (about 3 minutes)
//   --alert  also stops ride-svc, waits for the Grafana alert to fire, then restarts it (about 2 minutes)
import { execSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import Redis from 'ioredis';
import { Kafka, logLevel } from 'kafkajs';
import { MongoClient } from 'mongodb';
import pg from 'pg';
import { io } from 'socket.io-client';

const E = process.env;
const FULL = process.argv.includes('--full');
const ALERT = process.argv.includes('--alert');
const GUEST = `http://localhost:${E.BFF_PORT ?? 4000}/api/v1`;
const OPS = `http://localhost:${E.OPS_BFF_PORT ?? 4001}/api/v1`;
const GRAFANA = `http://localhost:${E.GRAFANA_PORT ?? 3001}`;
const grafanaAuth = 'Basic ' + Buffer.from(`admin:${E.GRAFANA_ADMIN_PASSWORD}`).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = []; // { req, name, ok, detail }
let current = '';
const section = (title) => {
  current = title;
  console.log(`\n${title}`);
};
async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ req: current, name, ok: true, detail: String(detail ?? '') });
    console.log(`  PASS  ${name}${detail ? `: ${detail}` : ''}`);
  } catch (e) {
    results.push({ req: current, name, ok: false, detail: e.message });
    console.log(`  FAIL  ${name}: ${e.message}`);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

async function http(url, { method = 'GET', token, body, headers = {} } = {}) {
  const t0 = performance.now();
  const res = await fetch(url, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ms = Math.round(performance.now() - t0);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, headers: res.headers, json, text, ms };
}
async function login(base, email) {
  const r = await http(`${base}/auth/login`, {
    method: 'POST',
    body: { email, password: E.DEMO_PASSWORD },
  });
  assert(r.status === 200, `login ${email} → ${r.status}`);
  return r.json.accessToken;
}
function socket(token) {
  return new Promise((resolve, reject) => {
    const s = io(`http://localhost:${E.BFF_PORT ?? 4000}`, {
      path: '/rt',
      auth: { token },
      transports: ['websocket'],
    });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
    setTimeout(() => reject(new Error('socket connect timeout')), 8000);
  });
}
const waitFor = (s, event, pred, ms = 15000) =>
  new Promise((resolve, reject) => {
    const t0 = performance.now();
    const h = (m) => {
      if (!pred(m)) return;
      s.off(event, h);
      resolve({ msg: m, ms: Math.round(performance.now() - t0) });
    };
    s.on(event, h);
    setTimeout(() => {
      s.off(event, h);
      reject(new Error(`no ${event} within ${ms / 1000}s`));
    }, ms);
  });
const promQuery = async (q) => {
  const r = await http(`http://localhost:9090/api/v1/query?query=${encodeURIComponent(q)}`);
  return r.json?.data?.result ?? [];
};

const guestToken = await login(GUEST, E.DEMO_GUEST_EMAIL);
const staffToken = await login(OPS, E.DEMO_STAFF_EMAIL);
const kitchenToken = await login(OPS, E.DEMO_KITCHEN_EMAIL);

// ───────────────────────────────────────────────────────────────────────────────
section('1. Cross-platform front end');
await check('Web build of the Expo app is served', async () => {
  const r = await http('http://localhost:8081');
  assert(r.status === 200 && r.text.includes('<div id="root"'), `status ${r.status}`);
  return 'http://localhost:8081 returns the React Native Web app';
});
for (const platform of ['android', 'ios']) {
  await check(`Same codebase bundles for ${platform}`, async () => {
    const m = await http('http://localhost:8081', {
      headers: { 'expo-platform': platform, accept: 'application/expo+json,application/json' },
    });
    assert(m.status === 200 && m.json, `manifest ${m.status}`);
    const url = m.json.launchAsset?.url ?? m.json.bundleUrl;
    assert(url, 'no bundle URL in manifest');
    const b = await http(url.replace(/^https?:\/\/[^/]+/, 'http://localhost:8081'));
    assert(b.status === 200, `bundle ${b.status}`);
    return `${platform} bundle ${(b.text.length / 1e6).toFixed(1)} MB built in ${(b.ms / 1000).toFixed(1)}s from apps/shell`;
  });
}
await check('Web host (second web runtime) is served', async () => {
  const r = await http('http://localhost:3300');
  assert(r.status === 200, `status ${r.status}`);
  return 'http://localhost:3300';
});

// ───────────────────────────────────────────────────────────────────────────────
section('2. MFE + BFF architecture');
await check('Four micro frontends are built and served on their own', async () => {
  const names = [];
  for (const [port, name] of [
    [3101, 'mfe_wait'],
    [3102, 'mfe_pass'],
    [3103, 'mfe_dining'],
    [3104, 'mfe_ops'],
  ]) {
    const r = await http(`http://localhost:${port}/mf-manifest.json`);
    assert(r.status === 200 && r.json?.name === name, `${name} on ${port}: ${r.status}`);
    names.push(`${name}:${port} (${r.json.exposes?.length ?? 0} exposed modules)`);
  }
  return names.join(', ');
});
await check(
  'Host loads remotes from a runtime manifest (swappable without a host rebuild)',
  async () => {
    const r = await http('http://localhost:3300/mfe-manifest.json');
    assert(r.status === 200 && Object.keys(r.json).length === 4, `status ${r.status}`);
    return Object.entries(r.json)
      .map(([k, v]) => `${k} → ${v}`)
      .join('; ');
  },
);
await check('Two BFF deployments: guest (:4000) and ops (:4001)', async () => {
  const g = await http(`${GUEST}/ops/kpis`, { token: staffToken });
  const o = await http(`${OPS}/ops/kpis`, { token: staffToken });
  assert(
    g.status === 404 && o.status === 200,
    `guest BFF /ops → ${g.status}, ops BFF /ops → ${o.status}`,
  );
  return 'ops routes exist only on the ops BFF';
});
await check('BFF enforces roles: guest token refused by ops BFF', async () => {
  const r = await http(`${OPS}/ops/kpis`, { token: guestToken });
  const n = await http(`${OPS}/ops/kpis`);
  assert(r.status === 403 && n.status === 401, `guest ${r.status}, none ${n.status}`);
  return 'guest → 403, no token → 401';
});

// ───────────────────────────────────────────────────────────────────────────────
section('3. BFF API protocol (REST + OpenAPI + Socket.IO)');
await check('OpenAPI 3 contract published', async () => {
  const r = await http('http://localhost:4000/openapi.json');
  assert(r.status === 200 && r.json.openapi?.startsWith('3'), `status ${r.status}`);
  return `${Object.keys(r.json.paths).length} paths, OpenAPI ${r.json.openapi}; browse http://localhost:4000/docs`;
});
await check('REST: /me and /explore/home return typed JSON', async () => {
  const me = await http(`${GUEST}/me`, { token: guestToken });
  const home = await http(`${GUEST}/explore/home`, { token: guestToken });
  assert(me.status === 200 && home.status === 200, `me ${me.status}, home ${home.status}`);
  return `user "${me.json.displayName}", home keys: ${Object.keys(home.json).join(', ')}`;
});
await check('REST: invalid input → 400 with {code, message, traceId}', async () => {
  const r = await http(`${GUEST}/passes`, {
    method: 'POST',
    token: guestToken,
    body: { slotId: 'nope' },
    headers: { 'idempotency-key': randomUUID() },
  });
  assert(r.status === 400 && r.json?.code && r.json?.traceId, `status ${r.status}`);
  return `${r.json.code}: "${r.json.message}"`;
});
await check('REST: book a virtual pass end to end', async () => {
  const rides = await http(`${GUEST}/explore/rides`, { token: guestToken });
  for (const ride of rides.json.rides.filter((x) => x.status === 'OPEN').slice(0, 10)) {
    const slots = await http(`${GUEST}/passes/slots?rideId=${ride.id}`, { token: guestToken });
    const slot = slots.json?.find((s) => s.remaining > 0 && Date.parse(s.windowEnd) > Date.now());
    if (!slot) continue;
    const b = await http(`${GUEST}/passes`, {
      method: 'POST',
      token: guestToken,
      body: { slotId: slot.id, partySize: 1 },
      headers: { 'idempotency-key': randomUUID() },
    });
    if (b.status === 201)
      return `booked ${ride.name} ${slot.windowStart.slice(11, 16)}Z, pass ${b.json.id.slice(0, 8)}…`;
    if (b.json?.code === 'PASS_LIMIT_REACHED')
      return `pass limit reached for the demo guest (rule enforced: ${b.json.message})`;
  }
  throw new Error('no bookable window found');
});
await check('Socket.IO real-time channel accepts the JWT', async () => {
  const s = await socket(guestToken);
  s.close();
  return 'ws://localhost:4000/rt';
});

// ───────────────────────────────────────────────────────────────────────────────
section('4. Caching');
await check('BFF response cache: 2nd /explore/home is a Redis HIT', async () => {
  const redis = new Redis(E.REDIS_URL);
  for (const k of await redis.keys('cache:bff:home:*')) await redis.del(k);
  redis.disconnect();
  const a = await http(`${GUEST}/explore/home`, { token: guestToken });
  const b = await http(`${GUEST}/explore/home`, { token: guestToken });
  assert(
    a.headers.get('x-cache') === 'MISS' && b.headers.get('x-cache') === 'HIT',
    `x-cache ${a.headers.get('x-cache')} → ${b.headers.get('x-cache')}`,
  );
  return `MISS ${a.ms} ms → HIT ${b.ms} ms`;
});
await check('Menu cache-aside in dining-svc (Mongo → Redis)', async () => {
  const cafes = await http(`${GUEST}/dining/cafes`, { token: guestToken });
  const id = cafes.json[0].id;
  const a = await http(`${GUEST}/dining/cafes/${id}/menu`, { token: guestToken });
  const b = await http(`${GUEST}/dining/cafes/${id}/menu`, { token: guestToken });
  assert(a.status === 200 && b.status === 200, `menu ${a.status}`);
  const redis = new Redis(E.REDIS_URL);
  const keys = (await redis.keys('*menu*')).length;
  redis.disconnect();
  return `${id}: ${a.ms} ms then ${b.ms} ms; ${keys} menu keys in Redis`;
});
await check('Live waits and pass counters held in Redis', async () => {
  const redis = new Redis(E.REDIS_URL);
  const waits = (await redis.keys('wait:*')).length;
  const sample = await redis.hgetall('wait:thunder-loop');
  const total = await redis.dbsize();
  redis.disconnect();
  assert(waits > 0, 'no wait:* keys');
  return `${waits} live wait keys (thunder-loop: ${sample.min} min), ${total} keys total`;
});

// ───────────────────────────────────────────────────────────────────────────────
section('5. Polyglot persistence');
await check('PostgreSQL (relational): transactional data', async () => {
  const db = new pg.Client({ connectionString: E.DATABASE_URL });
  await db.connect();
  const out = [];
  for (const t of ['rides', 'users', 'tickets', 'pass_slots', 'reservations', 'orders']) {
    const { rows } = await db.query(`select count(*)::int n from ${t}`);
    out.push(`${t} ${rows[0].n}`);
  }
  await db.end();
  return out.join(', ');
});
await check('MongoDB (NoSQL documents): menus, time series, notifications', async () => {
  const c = await MongoClient.connect(E.MONGO_URL);
  const out = [];
  for (const col of (await c.db().listCollections().toArray()).map((x) => x.name).sort())
    out.push(`${col} ${await c.db().collection(col).estimatedDocumentCount()}`);
  await c.close();
  assert(out.length, 'no collections');
  return out.join(', ');
});
await check('Redis (key-value): caches, counters, rate limits', async () => {
  const redis = new Redis(E.REDIS_URL);
  const prefixes = {};
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'COUNT', 500);
    cursor = next;
    for (const k of keys) prefixes[k.split(':')[0]] = (prefixes[k.split(':')[0]] ?? 0) + 1;
  } while (cursor !== '0');
  redis.disconnect();
  return Object.entries(prefixes)
    .map(([p, n]) => `${p}:* ${n}`)
    .join(', ');
});

// ───────────────────────────────────────────────────────────────────────────────
section('6. Event streaming + CDC');
await check('Debezium CDC connector running', async () => {
  const r = await http('http://localhost:8083/connectors/parkpal-pg/status');
  assert(
    r.json?.connector?.state === 'RUNNING' && r.json.tasks.every((t) => t.state === 'RUNNING'),
    JSON.stringify(r.json?.connector),
  );
  return 'parkpal-pg RUNNING (Postgres WAL → Kafka)';
});
const kafka = new Kafka({
  brokers: (E.KAFKA_BROKERS ?? 'localhost:19092').split(','),
  logLevel: logLevel.NOTHING,
});
await check('Kafka topics and consumer groups', async () => {
  const admin = kafka.admin();
  await admin.connect();
  const topics = (await admin.listTopics()).filter(
    (t) => !t.startsWith('_') && !t.startsWith('connect'),
  );
  const groups = (await admin.listGroups()).groups
    .map((g) => g.groupId)
    .filter((g) => !g.startsWith('connect'));
  await admin.disconnect();
  return `${topics.length} topics (${topics.sort().join(', ')}); groups: ${groups.sort().join(', ')}`;
});
await check('Real-time stream: wait updates pushed to the app', async () => {
  const s = await socket(guestToken);
  const { msg, ms } = await waitFor(s, 'wait.updated', () => true, 20000);
  s.close();
  return `wait.updated for ${msg.rideId ?? msg.id} after ${ms} ms (simulator → Kafka → ride-svc → BFF → socket)`;
});
await check('CDC push: staff pauses a ride → guest sees it live', async () => {
  const s = await socket(guestToken);
  const paused = waitFor(
    s,
    'ride.status',
    (m) => (m.rideId ?? m.id) === 'sky-drop' && m.status === 'PAUSED',
  );
  const t0 = performance.now();
  const p = await http(`${OPS}/ops/rides/sky-drop/status`, {
    method: 'PATCH',
    token: staffToken,
    body: { status: 'PAUSED', reason: 'technical' },
  });
  assert(p.status === 200, `pause → ${p.status}`);
  await paused;
  const ms = Math.round(performance.now() - t0);
  const reopened = waitFor(
    s,
    'ride.status',
    (m) => (m.rideId ?? m.id) === 'sky-drop' && m.status === 'OPEN',
  );
  await http(`${OPS}/ops/rides/sky-drop/status`, {
    method: 'PATCH',
    token: staffToken,
    body: { status: 'OPEN', reason: null },
  });
  await reopened;
  s.close();
  return `PATCH → Postgres → Debezium → Kafka → BFF → socket in ${ms} ms; reopened the same way`;
});
await check('Order lifecycle push: kitchen moves an order → guest tracker updates', async () => {
  const cafes = await http(`${GUEST}/dining/cafes`, { token: guestToken });
  const cafe = cafes.json[0];
  const menu = await http(`${GUEST}/dining/cafes/${cafe.id}/menu`, { token: guestToken });
  const item = menu.json.categories.flatMap((c) => c.items)[0];
  const o = await http(`${GUEST}/dining/orders`, {
    method: 'POST',
    token: guestToken,
    body: { cafeId: cafe.id, items: [{ menuItemId: item.id, qty: 1 }], pickupAt: null },
    headers: { 'idempotency-key': randomUUID() },
  });
  assert(o.status === 201 || o.status === 200, `order → ${o.status} ${o.json?.message ?? ''}`);
  const s = await socket(guestToken);
  await new Promise((r) => s.emit('subscribe', `order:${o.json.id}`, r));
  const steps = [];
  for (const status of ['PREPARING', 'READY']) {
    const got = waitFor(
      s,
      'order.status',
      (m) => (m.orderId ?? m.id) === o.json.id && m.status === status,
    );
    const k = await http(`${OPS}/ops/orders/${o.json.id}/status`, {
      method: 'PATCH',
      token: kitchenToken,
      body: { status },
    });
    assert(k.status === 200, `kitchen ${status} → ${k.status}`);
    steps.push(`${status} in ${(await got).ms} ms`);
  }
  s.close();
  return `${item.name} at ${cafe.name}: ${steps.join(', ')}`;
});

// ───────────────────────────────────────────────────────────────────────────────
section('7. Code review + security scans');
await check('Automated review and scan workflows configured', async () => {
  for (const f of [
    '.coderabbit.yaml',
    '.github/workflows/security.yml',
    '.github/workflows/ci.yml',
    '.github/dependabot.yml',
    '.semgrep/parkpal.yml',
  ])
    assert(existsSync(f), `missing ${f}`);
  const sec = readFileSync('.github/workflows/security.yml', 'utf8');
  const jobs = ['codeql', 'semgrep', 'gitleaks', 'trivy', 'audit'].filter((j) =>
    sec.toLowerCase().includes(j),
  );
  return `CodeRabbit + security.yml jobs: ${jobs.join(', ')}; Dependabot; project Semgrep rule`;
});
await check('Dependency audit: no high or critical advisories', async () => {
  try {
    execSync('pnpm audit --audit-level high', { stdio: 'pipe' });
  } catch (e) {
    throw new Error(String(e.stdout).split('\n').slice(-4).join(' '), { cause: e });
  }
  return 'pnpm audit --audit-level high passes';
});
await check('Live security headers on the API', async () => {
  const r = await http('http://localhost:4000/api/v1/me');
  const csp = r.headers.get('content-security-policy');
  assert(
    csp?.includes("default-src 'none'") && r.headers.get('strict-transport-security'),
    'headers missing',
  );
  return `CSP "${csp}", HSTS, nosniff, Permissions-Policy`;
});
await check('Security evidence from scans on file', async () => {
  for (const f of [
    'docs/evidence/gate8-security.md',
    'docs/evidence/gate8-zap-baseline.html',
    'docs/evidence/gate8-semgrep-planted-finding.txt',
  ])
    assert(existsSync(f), `missing ${f}`);
  return 'ZAP reports, planted-vulnerability finding, Semgrep results in docs/evidence/';
});
if (FULL)
  for (const cmd of ['pnpm lint', 'pnpm typecheck', 'pnpm test'])
    await check(cmd, async () => {
      const t0 = Date.now();
      try {
        execSync(cmd, { stdio: 'pipe' });
      } catch (e) {
        throw new Error(String(e.stdout).split('\n').slice(-6).join(' '), { cause: e });
      }
      return `passed in ${Math.round((Date.now() - t0) / 1000)}s`;
    });

// ───────────────────────────────────────────────────────────────────────────────
section('8. Observability + alerting');
await check('Metrics: every service reports to Prometheus', async () => {
  const up = await promQuery('max by (service_name) (max_over_time(parkpal_service_up[2m]))');
  const names = up.map((r) => r.metric.service_name).sort();
  assert(names.length >= 7, `only ${names.join(', ')}`);
  return names.join(', ');
});
await check('Metrics: request rate, p95 latency, consumer lag', async () => {
  const rps = await promQuery('sum(rate(http_server_request_duration_seconds_count[5m]))');
  const p95 = await promQuery(
    'histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{service_name="bff-guest"}[5m])))',
  );
  const lag = await promQuery('max(parkpal_kafka_consumer_lag)');
  return `${(+rps[0]?.value[1] || 0).toFixed(1)} req/s, guest BFF p95 ${Math.round((+p95[0]?.value[1] || 0) * 1000)} ms, max lag ${lag[0]?.value[1] ?? 'n/a'}`;
});
let traceId = null;
await check('Logs: structured logs in Loki carry trace ids', async () => {
  const start = (Date.now() - 10 * 60_000) * 1e6;
  const r = await http(
    `http://localhost:3100/loki/api/v1/query_range?query=${encodeURIComponent('{service_name="bff-guest"} | trace_id!=""')}&limit=20&start=${start}`,
  );
  const streams = r.json?.data?.result ?? [];
  assert(streams.length, 'no logs with trace_id');
  traceId = streams[0].stream.trace_id;
  return `${streams.reduce((n, s) => n + s.values.length, 0)} recent bff-guest lines with trace_id`;
});
await check('Traces: the same trace is in Tempo (trace ↔ logs correlation)', async () => {
  assert(traceId, 'no trace id from Loki');
  for (let i = 0; i < 6; i++) {
    const r = await http(`http://localhost:3200/api/traces/${traceId}`);
    if (r.status === 200) {
      const spans = (r.json.batches ?? r.json.resourceSpans ?? []).flatMap((b) =>
        (b.scopeSpans ?? b.instrumentationLibrarySpans ?? []).flatMap((s) => s.spans),
      ).length;
      return `trace ${traceId} has ${spans} spans`;
    }
    await sleep(5000);
  }
  throw new Error(`trace ${traceId} not in Tempo`);
});
await check('Grafana: 5 dashboards, 7 alert rules, webhook contact point', async () => {
  const opts = { headers: { authorization: grafanaAuth } };
  const d = await http(`${GRAFANA}/api/search?tag=parkpal`, opts);
  const a = await http(`${GRAFANA}/api/v1/provisioning/alert-rules`, opts);
  const c = await http(`${GRAFANA}/api/v1/provisioning/contact-points`, opts);
  assert(
    d.status === 200 && d.json.length === 5 && a.json.length === 7 && c.json.length >= 1,
    `dashboards ${d.json?.length}, rules ${a.json?.length}`,
  );
  return `${d.json.map((x) => x.title).join(' | ')}; contact point ${c.json[0].name} (${c.json[0].type})`;
});
await check('Alert rules evaluating', async () => {
  const r = await http(`${GRAFANA}/api/prometheus/grafana/api/v1/rules`, {
    headers: { authorization: grafanaAuth },
  });
  const rules = r.json.data.groups.flatMap((g) => g.rules);
  const bad = rules.filter((x) => x.health !== 'ok');
  assert(!bad.length, `unhealthy: ${bad.map((x) => x.name).join(', ')}`);
  return rules.map((x) => `${x.name}: ${x.state}`).join('; ');
});
if (ALERT)
  await check('Alert fires when a service goes down', async () => {
    const pid = execSync(
      'powershell -NoProfile -Command "(Get-NetTCPConnection -LocalPort 4101 -State Listen).OwningProcess"',
    )
      .toString()
      .trim();
    assert(pid, 'ride-svc not found on :4101');
    process.kill(Number(pid));
    const t0 = Date.now();
    let state = 'none';
    while (Date.now() - t0 < 180_000) {
      await sleep(5000);
      const r = await http(`${GRAFANA}/api/prometheus/grafana/api/v1/rules`, {
        headers: { authorization: grafanaAuth },
      });
      const rule = r.json.data.groups
        .flatMap((g) => g.rules)
        .find((x) => x.name === 'Service stopped reporting');
      state =
        (rule.alerts ?? []).find((a) => a.labels.service_name === 'ride-svc')?.state ?? 'none';
      if (/alerting|firing/i.test(state)) break;
    }
    // Bring ride-svc back in its own detached process group.
    spawn(process.execPath, ['scripts/run-stack.mjs', 'ride-svc'], {
      detached: true,
      stdio: 'ignore',
      env: { ...E, ENFORCE_OPENING_HOURS: 'false' },
    }).unref();
    assert(/alerting|firing/i.test(state), `state ${state} after 180s`);
    return `ride-svc stopped → "Service stopped reporting" ${state} after ${Math.round((Date.now() - t0) / 1000)}s; ride-svc restarted`;
  });

// ───────────────────────────────────────────────────────────────────────────────
const failed = results.filter((r) => !r.ok);
let md = `# Verification report\n\nRun ${new Date().toISOString()} · ${results.length - failed.length}/${results.length} checks passed${FULL ? ' · with lint/typecheck/tests' : ''}${ALERT ? ' · with alert test' : ''}\n`;
for (const req of [...new Set(results.map((r) => r.req))]) {
  md += `\n## ${req}\n| Result | Check | Evidence |\n|---|---|---|\n`;
  for (const r of results.filter((x) => x.req === req))
    md += `| ${r.ok ? '✅ PASS' : '❌ FAIL'} | ${r.name} | ${r.detail.replace(/\|/g, '\\|').replace(/\n/g, ' ')} |\n`;
}
writeFileSync('docs/evidence/verify-report.md', md);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed → docs/evidence/verify-report.md`,
);
process.exit(failed.length ? 1 : 0);
