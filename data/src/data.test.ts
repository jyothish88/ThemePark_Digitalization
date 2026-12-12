import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadParkConfig, ParkConfig, pointInPolygon, renderParkSvg } from './index.js';

const config = loadParkConfig();
const raw = () => JSON.parse(readFileSync(new URL('../park.config.json', import.meta.url), 'utf8'));

describe('park.config.json', () => {
  it('has the planned size (guide D1)', () => {
    expect(config.zones).toHaveLength(6);
    expect(config.rides).toHaveLength(24);
    expect(config.cafes.length).toBeGreaterThanOrEqual(7);
    const items = config.menus.flatMap((m) => m.categories.flatMap((c) => c.items));
    expect(items.length).toBeGreaterThanOrEqual(40);
    expect(items.length).toBeLessThanOrEqual(60);
    expect(config.shows).toHaveLength(4);
  });

  it('places every ride and café inside its zone polygon', () => {
    const zones = new Map(config.zones.map((z) => [z.id, z.polygon]));
    for (const e of [...config.rides, ...config.cafes]) {
      expect(pointInPolygon([e.x, e.y], zones.get(e.zoneId)!), e.id).toBe(true);
    }
  });

  it('covers every height band the family filter needs', () => {
    const bands = new Set(config.rides.map((r) => r.minHeightCm));
    for (const h of [0, 90, 100, 110, 120, 130, 140]) expect(bands.has(h), `band ${h}`).toBe(true);
    expect(config.rides.filter((r) => r.rainSensitive).length).toBeGreaterThanOrEqual(6);
  });

  it('has a connected walkway graph', () => {
    const adj = new Map<string, string[]>();
    for (const [a, b] of config.walkways.edges) {
      adj.set(a, [...(adj.get(a) ?? []), b]);
      adj.set(b, [...(adj.get(b) ?? []), a]);
    }
    const seen = new Set(['gate']);
    const queue = ['gate'];
    while (queue.length) {
      for (const n of adj.get(queue.shift()!) ?? []) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    expect(seen.size).toBe(config.walkways.nodes.length);
  });
});

describe('schema guards', () => {
  it('rejects a ride placed outside its zone', () => {
    const c = raw();
    c.rides[0].x = 900;
    const r = ParkConfig.safeParse(c);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain('outside zone');
  });
  it('rejects duplicate ids and unknown zones', () => {
    const c = raw();
    c.rides[1].id = c.rides[0].id;
    c.cafes[0].zoneId = 'nowhere';
    const msgs = JSON.stringify(ParkConfig.safeParse(c).error?.issues);
    expect(msgs).toContain('duplicate id');
    expect(msgs).toContain('unknown zone');
  });
  it('rejects a café without a menu', () => {
    const c = raw();
    c.menus = c.menus.slice(1);
    expect(JSON.stringify(ParkConfig.safeParse(c).error?.issues)).toContain('has no menu');
  });
});

describe('park map SVG', () => {
  const svg = renderParkSvg(config);
  it('has an element for every zone, ride, café and show id', () => {
    for (const e of [...config.zones, ...config.rides, ...config.cafes, ...config.shows]) {
      expect(svg, e.id).toContain(`id="${e.id}"`);
    }
  });
  it('matches the committed map file', () => {
    expect(readFileSync(new URL('../map/park-map.svg', import.meta.url), 'utf8')).toBe(svg);
  });
});
