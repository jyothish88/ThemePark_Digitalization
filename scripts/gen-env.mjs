// Creates .env from .env.example with random dev secrets.
// If .env exists, only appends keys that are missing; existing values are never changed.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../.env', import.meta.url);
const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
const existing = existsSync(target) ? readFileSync(target, 'utf8') : '';
const vars = {};
for (const line of existing.split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) vars[m[1]] = m[2];
}

const added = [];
const out = [];
for (const line of example.split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) {
    if (!existing) out.push(line);
    continue;
  }
  const [, key, raw] = m;
  if (key in vars) {
    if (!existing) out.push(`${key}=${vars[key]}`);
    continue;
  }
  // Random secrets first, then ${VAR} expansion against values defined so far.
  const value = raw
    .replace(/__RANDOM__/g, () => randomBytes(24).toString('hex'))
    .replace(/\$\{([A-Z0-9_]+)\}/g, (_, k) => vars[k] ?? '');
  vars[key] = value;
  out.push(`${key}=${value}`);
  added.push(key);
}

if (!existing) {
  writeFileSync(target, out.join('\n'));
  console.log('Created .env with fresh dev secrets.');
} else if (added.length) {
  writeFileSync(
    target,
    `${existing.replace(/\n*$/, '\n')}\n# Added by env:gen\n${out.join('\n')}\n`,
  );
  console.log(`Added to .env: ${added.join(', ')}`);
} else {
  console.log('.env is up to date.');
}
