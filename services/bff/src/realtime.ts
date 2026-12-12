import { NotificationMessage, RealtimeEvents, rooms, Topics, WaitUpdate } from '@parkpal/contracts';
import { gauge, runConsumer, type Logger, type Redis } from '@parkpal/shared';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Server as HttpServer } from 'node:http';
import type { Kafka } from 'kafkajs';
import { Server } from 'socket.io';
import { z } from 'zod';
import type { Auth } from './auth.js';
import type { ServiceClient } from './clients.js';

const NOTIFY_EVENT: Record<string, string> = {
  PASS_WINDOW_OPEN: RealtimeEvents.PASS_WINDOW_OPEN,
  PASS_EXTENDED: RealtimeEvents.PASS_EXTENDED,
  ORDER_READY: RealtimeEvents.ORDER_STATUS,
  RIDE_PAUSED: RealtimeEvents.RIDE_STATUS,
  RIDE_REOPENED: RealtimeEvents.RIDE_STATUS,
};
const Change = z.looseObject({
  before: z.record(z.string(), z.unknown()).nullable().optional(),
  after: z.record(z.string(), z.unknown()).nullable(),
});

export interface RealtimeDeps {
  redis: Redis;
  auth: Auth;
  logger: Logger;
  corsOrigins: string[];
  dining: ServiceClient;
}

/**
 * Socket.IO at /rt (guide C3). JWT in the handshake; every socket joins its user room, staff join "ops".
 * The Redis adapter lets any BFF instance emit to sockets held by another.
 */
export function attachRealtime(server: HttpServer, d: RealtimeDeps) {
  gauge('parkpal.ws.connections', 'Open Socket.IO connections on this BFF', () => [
    [io.engine.clientsCount, {}],
  ]);
  const io = new Server(server, {
    path: '/rt',
    cors: { origin: d.corsOrigins },
    serveClient: false,
  });
  const pub = d.redis.duplicate();
  const sub = d.redis.duplicate();
  io.adapter(createAdapter(pub, sub));

  io.use(async (socket, next) => {
    try {
      const token = (socket.handshake.auth as { token?: unknown }).token;
      if (typeof token !== 'string') throw new Error('missing token');
      socket.data.user = await d.auth.verifyAccess(token);
      next();
    } catch {
      next(new Error('UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as { id: string; role: string };
    void socket.join(rooms.user(user.id));
    if (user.role !== 'guest') void socket.join(rooms.ops);
    // Clients pick which ride or order to follow. Order rooms are checked for ownership.
    socket.on('subscribe', async (room: unknown, ack?: (r: { ok: boolean }) => void) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (typeof room !== 'string' || room.length > 80) return reply({ ok: false });
      if (room.startsWith('ride:')) {
        await socket.join(room);
        return reply({ ok: true });
      }
      if (room.startsWith('order:')) {
        try {
          await d.dining(`/orders/${encodeURIComponent(room.slice(6))}`, { user: user as never });
          await socket.join(room);
          return reply({ ok: true });
        } catch {
          return reply({ ok: false });
        }
      }
      reply({ ok: false });
    });
    socket.on(
      'unsubscribe',
      (room: unknown) => typeof room === 'string' && void socket.leave(room),
    );
  });

  /** Kafka → sockets. Pure function of the message so it can be unit tested without Kafka. */
  function emitFor(topic: string, value: unknown) {
    if (topic === Topics.WAITS_UPDATED) {
      const w = WaitUpdate.parse(value);
      io.emit(RealtimeEvents.WAIT_UPDATED, w); // home and map show every ride's wait
      return;
    }
    if (topic === Topics.NOTIFICATIONS_OUT) {
      const n = NotificationMessage.parse(value);
      const event = NOTIFY_EVENT[n.type];
      if (event) io.to(rooms.user(n.userId)).emit(event, n);
      io.to(rooms.user(n.userId)).emit('notification', n);
      return;
    }
    const c = Change.parse(value);
    if (!c.after) return;
    if (topic === Topics.CDC_RIDES && c.before?.status !== c.after.status) {
      const msg = {
        rideId: c.after.id,
        status: c.after.status,
        reason: c.after.status_reason ?? null,
      };
      io.emit(RealtimeEvents.RIDE_STATUS, msg);
    }
    if (topic === Topics.CDC_ORDERS && c.before?.status !== c.after.status) {
      const msg = {
        orderId: c.after.id,
        status: c.after.status,
        pickupWindow: c.after.pickup_window ?? null,
      };
      io.to(rooms.order(String(c.after.id)))
        .to(rooms.ops)
        .emit(RealtimeEvents.ORDER_STATUS, msg);
    }
  }

  async function startConsumer(kafka: Kafka, groupId: string) {
    return runConsumer({
      kafka,
      redis: d.redis,
      logger: d.logger,
      groupId,
      topics: [Topics.WAITS_UPDATED, Topics.NOTIFICATIONS_OUT, Topics.CDC_RIDES, Topics.CDC_ORDERS],
      handle: async (topic, value) => emitFor(topic, value),
    });
  }

  async function close() {
    await io.close();
    await Promise.allSettled([pub.quit(), sub.quit()]);
  }
  return { io, emitFor, startConsumer, close };
}
