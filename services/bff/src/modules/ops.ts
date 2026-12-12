import { Id, OrderStatus, RideStatus, type Ride } from '@parkpal/contracts';
import { pointInPolygon } from '@parkpal/park-data';
import { requireUser, validate } from '@parkpal/shared';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { reqId, type BffDeps } from '../deps.js';

type LiveRide = Ride & { waitMin: number | null };
/** Waits above this raise an ops alert. */
const LONG_WAIT_MIN = 60;

export function opsRoutes(d: BffDeps) {
  const r = Router();
  const staff = (req: Request) => ({
    user: requireUser(req, 'staff', 'admin'),
    requestId: reqId(req),
  });
  const anyStaff = (req: Request) => ({
    user: requireUser(req, 'staff', 'kitchen', 'admin'),
    requestId: reqId(req),
  });

  r.get('/ops/kpis', async (req, res) => {
    const c = anyStaff(req);
    const [rides, slots, orders] = await Promise.allSettled([
      d.svc.ride<LiveRide[]>('/rides', c),
      d.svc.pass<{ capacity: number; booked: number }[]>('/ops/slots', c),
      d.svc.dining<{ lastHour: number; active: number; ready: number }>('/ops/stats', c),
    ]);
    const rs = rides.status === 'fulfilled' ? rides.value : null;
    const waits = rs?.flatMap((x) => (x.waitMin === null ? [] : [x.waitMin])) ?? [];
    const sl = slots.status === 'fulfilled' ? slots.value : null;
    const cap = sl?.reduce((s, x) => s + x.capacity, 0) ?? 0;
    res.json({
      rides: rs && {
        open: rs.filter((x) => x.status === 'OPEN').length,
        paused: rs.filter((x) => x.status === 'PAUSED').length,
        closed: rs.filter((x) => x.status === 'CLOSED').length,
      },
      avgWaitMin: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
      maxWaitMin: waits.length ? Math.max(...waits) : null,
      passes: sl && { booked: sl.reduce((s, x) => s + x.booked, 0), capacity: cap },
      orders: orders.status === 'fulfilled' ? orders.value : null,
      degraded: [rides, slots, orders].some((s) => s.status === 'rejected'),
      generatedAt: d.now().toISOString(),
    });
  });

  // Average wait per zone, for colouring the ops map.
  r.get('/ops/heatmap', async (req, res) => {
    const rides = await d.svc.ride<LiveRide[]>('/rides', anyStaff(req));
    res.json(
      d.park.zones.map((z) => {
        const waits = rides
          .filter((x) => x.waitMin !== null && pointInPolygon([x.x, x.y], z.polygon))
          .map((x) => x.waitMin!);
        return {
          zoneId: z.id,
          name: z.name,
          polygon: z.polygon,
          rides: waits.length,
          avgWaitMin: waits.length
            ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length)
            : null,
        };
      }),
    );
  });

  r.get('/ops/cafes', (req, res) => {
    anyStaff(req);
    res.json(d.park.cafes.map((c) => ({ id: c.id, name: c.name })));
  });

  r.get('/ops/rides', async (req, res) => void res.json(await d.svc.ride('/rides', anyStaff(req))));

  r.patch('/ops/rides/:id/status', async (req, res) => {
    const body = validate(
      z.object({ status: RideStatus, reason: z.string().max(40).nullable().optional() }),
      req.body,
    );
    res.json(
      await d.svc.ride(`/rides/${encodeURIComponent(validate(Id, req.params.id))}/status`, {
        ...staff(req),
        method: 'PATCH',
        body,
      }),
    );
  });

  r.get('/ops/slots', async (req, res) => {
    const q = validate(z.object({ rideId: Id.optional() }), req.query);
    const c = staff(req);
    res.json(
      q.rideId
        ? await d.svc.pass('/slots', { ...c, query: { rideId: q.rideId } })
        : await d.svc.pass('/ops/slots', c),
    );
  });

  r.put('/ops/slots/:id', async (req, res) => {
    const body = validate(z.object({ capacity: z.number().int().min(0).max(5000) }), req.body);
    res.json(
      await d.svc.pass(`/slots/${validate(z.uuid(), req.params.id)}/capacity`, {
        ...staff(req),
        method: 'PUT',
        body,
      }),
    );
  });

  r.post('/ops/passes/call-batch', async (req, res) => {
    const body = validate(z.object({ rideId: Id }), req.body);
    res.json(await d.svc.pass('/passes/call-batch', { ...staff(req), method: 'POST', body }));
  });

  r.get('/ops/orders', async (req, res) => {
    const q = validate(z.object({ cafe: Id }), req.query);
    res.json(
      await d.svc.dining('/kitchen/orders', { ...anyStaff(req), query: { cafeId: q.cafe } }),
    );
  });

  r.patch('/ops/orders/:id/status', async (req, res) => {
    const body = validate(z.object({ status: OrderStatus }), req.body);
    res.json(
      await d.svc.dining(`/orders/${validate(z.uuid(), req.params.id)}/status`, {
        ...anyStaff(req),
        method: 'PATCH',
        body,
      }),
    );
  });

  // Live operational alerts derived from current state. Infrastructure alerts come from Grafana (Phase 8).
  r.get('/ops/alerts', async (req, res) => {
    const rides = await d.svc.ride<LiveRide[]>('/rides', anyStaff(req));
    const alerts = rides.flatMap((x) => {
      if (x.status === 'PAUSED')
        return [
          {
            id: `paused:${x.id}`,
            severity: 'warning',
            rideId: x.id,
            message: `${x.name} is paused${x.statusReason ? ` (${x.statusReason})` : ''}`,
          },
        ];
      if ((x.waitMin ?? 0) > LONG_WAIT_MIN)
        return [
          {
            id: `wait:${x.id}`,
            severity: 'info',
            rideId: x.id,
            message: `${x.name} wait is ${x.waitMin} min`,
          },
        ];
      return [];
    });
    res.json(alerts);
  });
  return r;
}
