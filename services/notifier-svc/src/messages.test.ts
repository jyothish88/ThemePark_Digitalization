import { describe, expect, it } from 'vitest';
import {
  notificationId,
  orderReadyMessage,
  passWindowOpenMessage,
  rideStatusMessage,
} from './messages.js';
import { isExpoToken } from './push.js';

describe('notification messages', () => {
  it('words a rain pause and a reopen', () => {
    expect(rideStatusMessage('sky-drop', 'Sky Drop', 'PAUSED', 'rain')).toMatchObject({
      type: 'RIDE_PAUSED',
      title: 'Sky Drop is paused',
    });
    expect(rideStatusMessage('sky-drop', 'Sky Drop', 'PAUSED', 'rain').body).toContain('rain');
    expect(rideStatusMessage('sky-drop', 'Sky Drop', 'OPEN', null).type).toBe('RIDE_REOPENED');
  });
  it('shows windows in park time', () => {
    const m = passWindowOpenMessage(
      'r1',
      'thunder-loop',
      'Thunder Loop',
      new Date('2026-12-12T05:10:00Z'),
      new Date('2026-12-12T06:10:00Z'),
      'Asia/Kolkata',
    );
    expect(m.body).toContain('10:40–11:40');
  });
  it('names the pickup window', () => {
    expect(orderReadyMessage('o1', 'Dino Diner', 3).body).toBe(
      'Pick it up at window 3, Dino Diner.',
    );
  });
  it('derives a stable UUID-shaped id', () => {
    const a = notificationId('ORDER_READY', 'u1', 'o1:READY');
    expect(a).toBe(notificationId('ORDER_READY', 'u1', 'o1:READY'));
    expect(a).not.toBe(notificationId('ORDER_READY', 'u2', 'o1:READY'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('accepts only Expo push tokens', () => {
    expect(isExpoToken('ExponentPushToken[abc123]')).toBe(true);
    expect(isExpoToken('https://evil.example/hook')).toBe(false);
  });
});
