import { loadParkConfig } from '@parkpal/park-data';
import { describe, expect, it } from 'vitest';
import { heightSplit, walkRoute } from './modules/explore.js';
import { buildOpenApi } from './openapi.js';

const park = loadParkConfig();

describe('explore helpers', () => {
  it('splits the family by height', () => {
    expect(
      heightSplit(120, [
        { name: 'Priya', heightCm: 163 },
        { name: 'Mira', heightCm: 98 },
      ]),
    ).toEqual({ canRide: ['Priya'], cannotRide: ['Mira'] });
  });
  it('routes between two rides along walkways', () => {
    const [a, b] = [park.rides[0]!, park.rides.at(-1)!];
    const r = walkRoute(park, a.id, b.id);
    expect(r.points[0]).toEqual({ x: a.x, y: a.y });
    expect(r.points.at(-1)).toEqual({ x: b.x, y: b.y });
    expect(r.distanceM).toBeGreaterThanOrEqual(Math.round(Math.hypot(a.x - b.x, a.y - b.y)));
    expect(r.walkMin).toBe(Math.max(1, Math.ceil(r.distanceM / 70)));
  });
  it('routes from a zone (its centre) to a ride', () => {
    const r = walkRoute(park, park.zones[0]!.id, park.rides[0]!.id);
    expect(r.points.length).toBeGreaterThanOrEqual(2);
    expect(r.walkMin).toBeGreaterThan(0);
  });
  it('rejects unknown places', () => {
    expect(() => walkRoute(park, 'nowhere', park.rides[0]!.id)).toThrow('Unknown place');
  });
});

describe('openapi', () => {
  it('documents both BFFs with unique operation ids', () => {
    for (const mode of ['guest', 'ops'] as const) {
      const doc = buildOpenApi(mode);
      const ids = Object.values(doc.paths).flatMap((p) =>
        Object.values(p).map((o) => (o as { operationId: string }).operationId),
      );
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(buildOpenApi('guest').paths['/passes']).toHaveProperty('post.parameters');
    expect(buildOpenApi('ops').paths).not.toHaveProperty('/auth/signup');
  });
});
