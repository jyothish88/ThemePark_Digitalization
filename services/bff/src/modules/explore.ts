import {
  ErrorCodes,
  Id,
  RideListQuery,
  RouteQuery,
  type ExploreHome,
  type Pass,
  type Ride,
  type RideCard,
} from '@parkpal/contracts';
import { schema } from '@parkpal/db';
import { renderParkSvg, type ParkConfig } from '@parkpal/park-data';
import { AppError, requireUser, validate, type RequestUser } from '@parkpal/shared';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { reqId, type BffDeps } from '../deps.js';
import { responseCache } from '../middleware.js';

type LiveRide = Ride & { waitMin: number | null };
const ACTIVE = new Set(['BOOKED', 'CALLED']);

/** Who in the family is tall enough for a ride. */
export function heightSplit(minHeightCm: number, family: { name: string; heightCm: number }[]) {
  return {
    canRide: family.filter((f) => f.heightCm >= minHeightCm).map((f) => f.name),
    cannotRide: family.filter((f) => f.heightCm < minHeightCm).map((f) => f.name),
  };
}

/** Shortest walk on the walkway graph (Dijkstra; ~10 nodes so a linear scan is fine). Map units are metres. */
export function walkRoute(park: ParkConfig, fromId: string, toId: string) {
  const places = new Map<string, { x: number; y: number }>([
    ...park.walkways.nodes.map((n) => [n.id, n] as const),
    ...park.rides.map((r) => [r.id, r] as const),
    ...park.cafes.map((c) => [c.id, c] as const),
    // A zone means "somewhere in it": start from its centre.
    ...park.zones.map((z) => {
      const n = z.polygon.length;
      return [
        z.id,
        {
          x: Math.round(z.polygon.reduce((s, p) => s + p[0], 0) / n),
          y: Math.round(z.polygon.reduce((s, p) => s + p[1], 0) / n),
        },
      ] as const;
    }),
  ]);
  const from = places.get(fromId);
  const to = places.get(toId);
  if (!from || !to) throw new AppError(ErrorCodes.NOT_FOUND, 'Unknown place');
  const nodes = park.walkways.nodes;
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const nearest = (p: { x: number; y: number }) =>
    nodes.reduce((best, n) => (dist(n, p) < dist(best, p) ? n : best));
  const start = nearest(from);
  const goal = nearest(to);

  const adj = new Map<string, string[]>();
  for (const [a, b] of park.walkways.edges) {
    adj.set(a, [...(adj.get(a) ?? []), b]);
    adj.set(b, [...(adj.get(b) ?? []), a]);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const best = new Map<string, number>([[start.id, 0]]);
  const prev = new Map<string, string>();
  const open = new Set([start.id]);
  while (open.size) {
    const cur = [...open].reduce((a, b) => (best.get(a)! <= best.get(b)! ? a : b));
    open.delete(cur);
    if (cur === goal.id) break;
    for (const nb of adj.get(cur) ?? []) {
      const alt = best.get(cur)! + dist(byId.get(cur)!, byId.get(nb)!);
      if (alt < (best.get(nb) ?? Infinity)) {
        best.set(nb, alt);
        prev.set(nb, cur);
        open.add(nb);
      }
    }
  }
  if (!best.has(goal.id))
    throw new AppError(ErrorCodes.NOT_FOUND, 'No walking route between those places');
  const path = [goal.id];
  while (path[0] !== start.id) path.unshift(prev.get(path[0]!)!);
  const points = [from, ...path.map((id) => byId.get(id)!), to].map(({ x, y }) => ({ x, y }));
  const distanceM = Math.round(points.slice(1).reduce((s, p, i) => s + dist(points[i]!, p), 0));
  return {
    from: fromId,
    to: toId,
    points,
    distanceM,
    walkMin: Math.max(1, Math.ceil(distanceM / 70)),
  };
}

export function exploreRoutes(d: BffDeps) {
  const r = Router();
  const svg = renderParkSvg(d.park);

  const family = async (userId: string) =>
    d.db
      .select({ name: schema.familyMembers.name, heightCm: schema.familyMembers.heightCm })
      .from(schema.familyMembers)
      .where(eq(schema.familyMembers.userId, userId));

  /** Parallel fan-out; a failed source degrades the answer instead of failing it (guide C3). */
  async function aggregate(user: RequestUser, requestId: string) {
    const [rides, passes, fam, weather] = await Promise.allSettled([
      d.svc.ride<LiveRide[]>('/rides', { user, requestId }),
      d.svc.pass<Pass[]>('/passes', { user, requestId }),
      family(user.id),
      d.weather(),
    ]);
    if (rides.status === 'rejected') throw rides.reason; // nothing to show without rides
    for (const s of [passes, fam, weather])
      if (s.status === 'rejected') d.logger.warn({ err: s.reason }, 'explore source failed');
    const held = new Set(
      passes.status === 'fulfilled'
        ? passes.value.filter((p) => ACTIVE.has(p.status)).map((p) => p.rideId)
        : [],
    );
    const members = fam.status === 'fulfilled' ? fam.value : [];
    const cards: RideCard[] = rides.value.map((x) => ({
      id: x.id,
      name: x.name,
      zoneId: x.zoneId,
      category: x.category,
      x: x.x,
      y: x.y,
      status: x.status,
      minHeightCm: x.minHeightCm,
      waitMin: x.waitMin,
      hasPass: held.has(x.id),
      ...heightSplit(x.minHeightCm, members),
    }));
    return {
      cards,
      members,
      weather: weather.status === 'fulfilled' ? weather.value : null,
      degraded: [passes, fam, weather].some((s) => s.status === 'rejected'),
    };
  }

  r.get('/explore/home', responseCache(d.redis, 'home', 15), async (req, res) => {
    const a = await aggregate(requireUser(req), reqId(req));
    const out: ExploreHome = {
      rides: a.cards,
      weather: a.weather,
      degraded: a.degraded,
      generatedAt: d.now().toISOString(),
    };
    res.json(out);
  });

  r.get('/explore/rides', async (req, res) => {
    const q = validate(RideListQuery, req.query);
    const a = await aggregate(requireUser(req), reqId(req));
    let rides = a.cards.filter(
      (c) => (!q.zone || c.zoneId === q.zone) && (!q.category || c.category === q.category),
    );
    if (q.fitsFamily && a.members.length) rides = rides.filter((c) => c.cannotRide.length === 0);
    const thrill = new Map(d.park.rides.map((x) => [x.id, x.thrillLevel]));
    const sorters = {
      // Open rides first, shortest wait first; closed ones last.
      wait: (x: RideCard, y: RideCard) =>
        (x.waitMin ?? 1e9) - (y.waitMin ?? 1e9) || x.name.localeCompare(y.name),
      name: (x: RideCard, y: RideCard) => x.name.localeCompare(y.name),
      thrill: (x: RideCard, y: RideCard) =>
        thrill.get(y.id)! - thrill.get(x.id)! || x.name.localeCompare(y.name),
    };
    res.json({ rides: rides.sort(sorters[q.sort]), degraded: a.degraded });
  });

  r.get('/explore/rides/:id', async (req, res) => {
    const user = requireUser(req);
    const id = validate(Id, req.params.id);
    const [ride, fam] = await Promise.all([
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format -- an internal API path from a validated, escaped id, not HTML
      d.svc.ride<LiveRide>(`/rides/${encodeURIComponent(id)}`, { user, requestId: reqId(req) }),
      family(user.id),
    ]);
    const cfg = d.park.rides.find((x) => x.id === id);
    res.json({
      ...ride,
      description: cfg?.description ?? null,
      ...heightSplit(ride.minHeightCm, fam),
    });
  });

  // Static per deploy: short client cache so a new map reaches phones within minutes.
  r.get('/explore/map', (req, res) => {
    requireUser(req);
    res.setHeader('cache-control', 'private, max-age=300');
    res.json({
      svg,
      zones: d.park.zones.map(({ id, name, color }) => ({ id, name, color })),
      rides: d.park.rides.map(({ id, name, zoneId, x, y }) => ({ id, name, zoneId, x, y })),
      cafes: d.park.cafes.map(({ id, name, zoneId, x, y }) => ({ id, name, zoneId, x, y })),
      shows: d.park.shows.map(({ id, name, times }) => ({ id, name, times })),
    });
  });

  r.get('/explore/route', (req, res) => {
    requireUser(req);
    const q = validate(RouteQuery, req.query);
    res.json(walkRoute(d.park, q.from, q.to));
  });
  return r;
}
