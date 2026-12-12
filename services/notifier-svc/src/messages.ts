import { createHash } from 'node:crypto';
import type { NotificationMessage } from '@parkpal/contracts';

type Draft = Pick<NotificationMessage, 'type' | 'title' | 'body' | 'data'>;

/** "14:30" in the park's time zone. */
export const hhmm = (iso: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(iso);

/**
 * Same source change + same user → same id, so a redelivered CDC event can't notify twice.
 * Formatted as a v4-shaped UUID so it validates as one.
 */
export function notificationId(...parts: (string | number)[]): string {
  const h = createHash('sha256').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export const rideStatusMessage = (
  rideId: string,
  rideName: string,
  status: 'PAUSED' | 'OPEN',
  reason: string | null,
): Draft =>
  status === 'PAUSED'
    ? {
        type: 'RIDE_PAUSED',
        title: `${rideName} is paused`,
        body:
          reason === 'rain'
            ? 'Paused for rain. Your pass stays valid, and we’ll move it if needed.'
            : 'Temporarily paused. Your pass stays valid.',
        data: { rideId, reason },
      }
    : {
        type: 'RIDE_REOPENED',
        title: `${rideName} is open again`,
        body: 'Rides are running. Head over when your window opens.',
        data: { rideId },
      };

export const passWindowOpenMessage = (
  reservationId: string,
  rideId: string,
  rideName: string,
  start: Date,
  end: Date,
  tz: string,
): Draft => ({
  type: 'PASS_WINDOW_OPEN',
  title: `Time for ${rideName}`,
  body: `Your return window is ${hhmm(start, tz)}–${hhmm(end, tz)}. Show your pass QR at the entrance.`,
  data: { reservationId, rideId, windowStart: start.toISOString(), windowEnd: end.toISOString() },
});

export const passMovedMessage = (
  reservationId: string,
  rideId: string,
  rideName: string,
  start: Date,
  end: Date,
  tz: string,
): Draft => ({
  type: 'PASS_EXTENDED',
  title: `${rideName} pass moved`,
  body: `Because of a pause, your new window is ${hhmm(start, tz)}–${hhmm(end, tz)}.`,
  data: { reservationId, rideId, windowStart: start.toISOString(), windowEnd: end.toISOString() },
});

export const orderReadyMessage = (
  orderId: string,
  cafeName: string,
  pickupWindow: number | null,
): Draft => ({
  type: 'ORDER_READY',
  title: 'Your tray is ready',
  body: pickupWindow
    ? `Pick it up at window ${pickupWindow}, ${cafeName}.`
    : `Pick it up at ${cafeName}.`,
  data: { orderId, pickupWindow },
});
