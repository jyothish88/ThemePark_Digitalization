// Creates .env from .env.example with random dev secrets. Never overwrites an existing .env.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../.env', import.meta.url);
if (existsSync(target)) {
  console.log('.env already exists, leaving it untouched.');
  process.exit(0);
}
let text = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
text = text.replace(/__RANDOM__/g, () => randomBytes(24).toString('hex'));
// Expand ${VAR} references to values defined earlier in the file.
const vars = {};
text = text
  .split('\n')
  .map((line) => {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) return line;
    const value = m[2].replace(/\$\{([A-Z0-9_]+)\}/g, (_, k) => vars[k] ?? '');
    vars[m[1]] = value;
    return `${m[1]}=${value}`;
  })
  .join('\n');
writeFileSync(target, text);
console.log('Created .env with fresh dev secrets.');
