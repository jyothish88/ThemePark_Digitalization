// PUTs infra/debezium/pg-connector.json to Kafka Connect and waits until the connector and its task are RUNNING.
import { readFileSync } from 'node:fs';

const CONNECT = process.env.CONNECT_URL ?? 'http://localhost:8083';
const NAME = 'parkpal-pg';
const raw = readFileSync(new URL('../infra/debezium/pg-connector.json', import.meta.url), 'utf8');
// Credentials come from .env, never from the committed file.
const config = JSON.parse(
  raw.replace(/\$\{(\w+)\}/g, (_, k) => {
    if (!process.env[k]) throw new Error(`${k} is not set (run with --env-file=.env)`);
    return process.env[k];
  }),
);

const put = await fetch(`${CONNECT}/connectors/${NAME}/config`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(config),
});
if (!put.ok) throw new Error(`register failed: ${put.status} ${await put.text()}`);

for (let i = 0; i < 60; i++) {
  const s = await (await fetch(`${CONNECT}/connectors/${NAME}/status`)).json().catch(() => null);
  const task = s?.tasks?.[0];
  if (task?.state === 'FAILED')
    throw new Error(`connector task failed:\n${task.trace?.split('\n').slice(0, 5).join('\n')}`);
  if (s?.connector?.state === 'RUNNING' && task?.state === 'RUNNING') {
    process.stdout.write(`${NAME} RUNNING\n`);
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 1000));
}
throw new Error('connector did not reach RUNNING within 60 s');
