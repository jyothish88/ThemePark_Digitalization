import { Id, Topics, type Ride } from '@parkpal/contracts';
import { addDays, parkTimeToUtc, parkToday, type ParkConfig } from '@parkpal/park-data';
import { createService, validate, type Logger } from '@parkpal/shared';
import type { Producer } from 'kafkajs';
import { z } from 'zod';
import { parkHour, readings, type SimState } from './model.js';

export interface SimDeps {
  park: ParkConfig;
  logger: Logger;
  internalToken: string;
  timeZone: string;
  producer: Pick<Producer, 'send'>;
  /** ride-svc client: list rides, change a ride's status as the system user. */
  rides: {
    list: () => Promise<Ride[]>;
    setStatus: (id: string, status: 'OPEN' | 'PAUSED', reason: string | null) => Promise<unknown>;
  };
  state: SimState;
}

/** Produce one round of footfall for every open ride. Returns how many readings were sent. */
export async function tick(d: SimDeps, advanceMs: number): Promise<number> {
  d.state.simMs += advanceMs * d.state.speed;
  // A sped-up demo clock would run into the closed night and show 0-minute waits; jump to the next 09:00 instead.
  if (d.state.speed > 1 && parkHour(d.timeZone, new Date(d.state.simMs)) >= 21) {
    const tomorrow = addDays(parkToday(d.timeZone, new Date(d.state.simMs)), 1);
    d.state.simMs = parkTimeToUtc(tomorrow, '09:00', d.timeZone).getTime();
  }
  const open = new Set((await d.rides.list()).filter((r) => r.status === 'OPEN').map((r) => r.id));
  const out = readings(d.park.rides, open, d.state, d.timeZone);
  if (out.length)
    await d.producer.send({
      topic: Topics.FOOTFALL_RAW,
      messages: out.map((r) => ({ key: r.rideId, value: JSON.stringify(r) })),
    });
  return out.length;
}

/** Demo controls (internal only, behind the internal token like every service). */
export function createSimApp(d: SimDeps) {
  return createService({
    name: 'simulator',
    logger: d.logger,
    internalToken: d.internalToken,
    readiness: {},
    routes: (app) => {
      app.get('/status', (_req, res) => {
        res.json({
          simTime: new Date(d.state.simMs).toISOString(),
          speed: d.state.speed,
          surge: Object.fromEntries(d.state.surge),
        });
      });

      app.put('/speed', (req, res) => {
        d.state.speed = validate(z.object({ speed: z.number().min(0).max(120) }), req.body).speed;
        res.json({ speed: d.state.speed });
      });

      app.put('/clock', (req, res) => {
        d.state.simMs = new Date(
          validate(z.object({ at: z.iso.datetime() }), req.body).at,
        ).getTime();
        res.json({ simTime: new Date(d.state.simMs).toISOString() });
      });

      // Pause every rain-sensitive ride through ride-svc: the change flows on via CDC like a staff action.
      app.post('/scenarios/rain-storm', async (_req, res) => {
        const ids = d.park.rides.filter((r) => r.rainSensitive).map((r) => r.id);
        await Promise.all(ids.map((id) => d.rides.setStatus(id, 'PAUSED', 'rain')));
        d.logger.info({ rides: ids }, 'scenario rain-storm');
        res.json({ paused: ids });
      });

      app.post('/scenarios/clear-skies', async (_req, res) => {
        const paused = (await d.rides.list())
          .filter((r) => r.status === 'PAUSED' && r.statusReason === 'rain')
          .map((r) => r.id);
        await Promise.all(paused.map((id) => d.rides.setStatus(id, 'OPEN', null)));
        res.json({ reopened: paused });
      });

      app.post('/scenarios/surge', (req, res) => {
        const b = validate(z.object({ rideId: Id, factor: z.number().min(0).max(5) }), req.body);
        if (!d.park.rides.some((r) => r.id === b.rideId))
          return void res.status(404).json({ code: 'NOT_FOUND', message: 'Unknown ride' });
        if (b.factor === 1) d.state.surge.delete(b.rideId);
        else d.state.surge.set(b.rideId, b.factor);
        res.json({ rideId: b.rideId, factor: b.factor });
      });
    },
  });
}
