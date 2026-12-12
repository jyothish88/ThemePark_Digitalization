import { describe, expect, it } from 'vitest';
import {
  BookPassRequest,
  canTransitionOrder,
  FamilyMember,
  ORDER_TRANSITIONS,
  OrderStatus,
} from './index.js';

describe('order state machine', () => {
  it('allows the happy path', () => {
    expect(canTransitionOrder('PLACED', 'PREPARING')).toBe(true);
    expect(canTransitionOrder('PREPARING', 'READY')).toBe(true);
    expect(canTransitionOrder('READY', 'PICKED_UP')).toBe(true);
  });
  it('rejects skipping states and leaving terminal states', () => {
    expect(canTransitionOrder('PLACED', 'PICKED_UP')).toBe(false);
    expect(canTransitionOrder('PICKED_UP', 'READY')).toBe(false);
    expect(canTransitionOrder('CANCELLED', 'PLACED')).toBe(false);
  });
  it('covers every status', () => {
    expect(Object.keys(ORDER_TRANSITIONS).sort()).toEqual([...OrderStatus.options].sort());
  });
});

describe('input validation', () => {
  it('rejects impossible heights', () => {
    expect(FamilyMember.safeParse({ name: 'Mira', heightCm: 98 }).success).toBe(true);
    expect(FamilyMember.safeParse({ name: 'Mira', heightCm: 20 }).success).toBe(false);
  });
  it('rejects a party of zero and a non-uuid slot', () => {
    expect(BookPassRequest.safeParse({ slotId: 'x', partySize: 1 }).success).toBe(false);
    expect(
      BookPassRequest.safeParse({ slotId: '3f1c2a8e-4b7d-4c1a-9e2f-1a2b3c4d5e6f', partySize: 0 })
        .success,
    ).toBe(false);
  });
});
