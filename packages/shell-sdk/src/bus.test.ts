import { describe, expect, it, vi } from 'vitest';
import { createBus } from './bus';

describe('event bus', () => {
  it('delivers typed payloads and unsubscribes', () => {
    const bus = createBus();
    const h = vi.fn();
    const off = bus.on('pass:booked', h);
    bus.emit('pass:booked', { passId: 'p1', rideId: 'sky-drop' });
    off();
    bus.emit('pass:booked', { passId: 'p2', rideId: 'sky-drop' });
    expect(h).toHaveBeenCalledTimes(1);
    expect(h).toHaveBeenCalledWith({ passId: 'p1', rideId: 'sky-drop' });
  });
});
