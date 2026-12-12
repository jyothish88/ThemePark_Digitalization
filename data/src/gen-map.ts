import { mkdirSync, writeFileSync } from 'node:fs';
import { renderParkSvg } from './map.js';
import { loadParkConfig } from './schema.js';

const out = new URL('../map/park-map.svg', import.meta.url);
mkdirSync(new URL('.', out), { recursive: true });
writeFileSync(out, renderParkSvg(loadParkConfig()));
console.warn(`Wrote ${out.pathname}`);
