// Waits until every running compose container reports healthy. Cross-platform (no bash).
import { execFileSync } from 'node:child_process';

const timeoutMs = Number(process.env.WAIT_TIMEOUT_MS ?? 240_000);
const args = [
  'compose',
  '-f',
  'infra/docker-compose.yml',
  '--env-file',
  '.env',
  'ps',
  '--format',
  'json',
];
const start = Date.now();

function status() {
  const out = execFileSync('docker', args, { encoding: 'utf8' }).trim();
  if (!out) return [];
  // Compose prints either a JSON array or one JSON object per line depending on version.
  const rows = out.startsWith('[') ? JSON.parse(out) : out.split('\n').map((l) => JSON.parse(l));
  return rows.map((r) => ({ name: r.Service, state: r.State, health: r.Health || 'none' }));
}

for (;;) {
  const rows = status();
  const pending = rows.filter(
    (r) => r.state !== 'running' || (r.health !== 'healthy' && r.health !== 'none'),
  );
  if (rows.length && !pending.length) {
    console.log(`All ${rows.length} containers healthy.`);
    for (const r of rows) console.log(`  ${r.name.padEnd(18)} ${r.health}`);
    process.exit(0);
  }
  if (Date.now() - start > timeoutMs) {
    console.error('Timed out waiting for containers:');
    for (const r of pending) console.error(`  ${r.name}: ${r.state}/${r.health}`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 3000));
}
