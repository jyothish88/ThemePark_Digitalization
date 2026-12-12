// Runs every built service with OpenTelemetry on (traces, metrics, logs → collector), logs in .logs/<name>.log.
// Usage: pnpm build && pnpm stack   (Ctrl+C stops them all). Needs `pnpm infra:obs` for the observability stack.
import { execSync, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';

const SERVICES = [
  ['ride-svc', 'services/ride-svc', []],
  ['pass-svc', 'services/pass-svc', []],
  ['dining-svc', 'services/dining-svc', []],
  ['notifier-svc', 'services/notifier-svc', []],
  ['bff-guest', 'services/bff', []],
  ['bff-ops', 'services/bff', ['--mode=ops']],
  ['simulator', 'services/simulator', []],
];
const only = process.argv.slice(2);
const version = (() => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'dev';
  }
})();
mkdirSync('.logs', { recursive: true });

const children = SERVICES.filter(([name]) => !only.length || only.includes(name)).map(
  ([name, cwd, args]) => {
    const log = createWriteStream(`.logs/${name}.log`, { flags: 'a' });
    const child = spawn(
      process.execPath,
      ['--env-file=../../.env', '--import', '@parkpal/shared/otel', 'dist/index.js', ...args],
      {
        cwd,
        env: {
          ...process.env,
          SERVICE_NAME: name,
          SERVICE_VERSION: process.env.SERVICE_VERSION ?? version,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    child.on('exit', (code) => process.stdout.write(`${name} exited (${code})\n`));
    process.stdout.write(`${name} started (pid ${child.pid})\n`);
    return child;
  },
);

const stop = () => {
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(0), 1500);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
