import { readFileSync } from 'node:fs';
import { RideCategory } from '@parkpal/contracts';
import { z } from 'zod';

/** All map coordinates live on one 1000×1000 grid shared by data and the SVG map. */
export const GRID = 1000;
const Coord = z.number().int().min(0).max(GRID);
const Point = z.tuple([Coord, Coord]);
const Slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be kebab-case');
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM');

export const Zone = z.object({
  id: Slug,
  name: z.string().min(1),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  polygon: z.array(Point).min(3),
});

export const RideConfig = z.object({
  id: Slug,
  zoneId: Slug,
  name: z.string().min(1),
  description: z.string().min(1),
  category: RideCategory,
  minHeightCm: z.number().int().min(0).max(200),
  throughputPerHr: z.number().int().min(100).max(5000),
  durationMin: z.number().positive().max(60),
  thrillLevel: z.number().int().min(1).max(5),
  rainSensitive: z.boolean(),
  /** 0..1, drives the simulator's queue size. */
  popularity: z.number().min(0).max(1),
  x: Coord,
  y: Coord,
});

export const CafeConfig = z.object({
  id: Slug,
  zoneId: Slug,
  name: z.string().min(1),
  cuisine: z.string().min(1),
  x: Coord,
  y: Coord,
  prepCapacityPer15Min: z.number().int().positive(),
  pickupWindows: z.number().int().min(1).max(10),
  opens: HHMM,
  closes: HHMM,
});

export const MenuItem = z.object({
  id: Slug,
  name: z.string().min(1),
  /** Minor currency units (paise for INR). */
  priceCents: z.number().int().positive(),
  prepMin: z.number().int().min(1).max(60),
  veg: z.boolean(),
  allergens: z.array(z.enum(['gluten', 'dairy', 'nuts', 'egg', 'soy', 'shellfish', 'sesame'])),
});

export const Menu = z.object({
  cafeId: Slug,
  categories: z
    .array(z.object({ name: z.string().min(1), items: z.array(MenuItem).min(1) }))
    .min(1),
});

export const Show = z.object({
  id: Slug,
  name: z.string().min(1),
  durationMin: z.number().int().positive(),
  times: z.array(HHMM).min(1),
  route: z.array(Point).min(1),
});

export const Walkways = z.object({
  nodes: z.array(z.object({ id: Slug, x: Coord, y: Coord })).min(2),
  edges: z.array(z.tuple([Slug, Slug])).min(1),
});

/** Ray-casting point-in-polygon test. */
export function pointInPolygon(
  [x, y]: readonly [number, number],
  poly: readonly (readonly [number, number])[],
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const ParkConfig = z
  .object({
    park: z.object({
      name: z.string().min(1),
      timezone: z.string().min(1),
      currency: z.string().length(3),
      opens: HHMM,
      closes: HHMM,
      passSlotMinutes: z.number().int().min(15).max(120),
      maxActivePassesPerTicket: z.number().int().min(1).max(10),
    }),
    zones: z.array(Zone).min(1),
    rides: z.array(RideConfig).min(1),
    cafes: z.array(CafeConfig).min(1),
    menus: z.array(Menu).min(1),
    shows: z.array(Show),
    walkways: Walkways,
  })
  .superRefine((c, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const zones = new Map(c.zones.map((z) => [z.id, z]));

    // Ids must be unique across rides, cafés, zones and shows: the SVG uses them as element ids.
    const seen = new Set<string>();
    for (const [kind, list] of [
      ['zones', c.zones],
      ['rides', c.rides],
      ['cafes', c.cafes],
      ['shows', c.shows],
    ] as const) {
      list.forEach((e, i) => {
        if (seen.has(e.id)) issue([kind, i, 'id'], `duplicate id "${e.id}"`);
        seen.add(e.id);
      });
    }
    for (const [kind, list] of [
      ['rides', c.rides],
      ['cafes', c.cafes],
    ] as const) {
      list.forEach((e, i) => {
        const zone = zones.get(e.zoneId);
        if (!zone) return issue([kind, i, 'zoneId'], `unknown zone "${e.zoneId}"`);
        if (!pointInPolygon([e.x, e.y], zone.polygon))
          issue([kind, i], `"${e.id}" at (${e.x},${e.y}) is outside zone "${zone.id}"`);
      });
    }
    const cafeIds = new Set(c.cafes.map((x) => x.id));
    const menuItemIds = new Set<string>();
    c.menus.forEach((m, i) => {
      if (!cafeIds.has(m.cafeId)) issue(['menus', i, 'cafeId'], `unknown cafe "${m.cafeId}"`);
      for (const item of m.categories.flatMap((k) => k.items)) {
        if (menuItemIds.has(item.id)) issue(['menus', i], `duplicate menu item "${item.id}"`);
        menuItemIds.add(item.id);
      }
    });
    for (const cafe of c.cafes) {
      if (!c.menus.some((m) => m.cafeId === cafe.id))
        issue(['cafes'], `cafe "${cafe.id}" has no menu`);
    }
    const nodeIds = new Set(c.walkways.nodes.map((n) => n.id));
    c.walkways.edges.forEach(([a, b], i) => {
      if (!nodeIds.has(a) || !nodeIds.has(b))
        issue(['walkways', 'edges', i], `edge ${a}-${b} references an unknown node`);
    });
  });

export type ParkConfig = z.infer<typeof ParkConfig>;
export type RideConfig = z.infer<typeof RideConfig>;
export type CafeConfig = z.infer<typeof CafeConfig>;

/** Reads and validates `data/park.config.json`. Works from both src/ and dist/ (both sit one level below data/). */
export function loadParkConfig(
  path: string | URL = new URL('../park.config.json', import.meta.url),
): ParkConfig {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const result = ParkConfig.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`park.config.json is invalid:\n${lines.join('\n')}`);
  }
  return result.data;
}
