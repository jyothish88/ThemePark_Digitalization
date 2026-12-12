import { describe, expect, it } from 'vitest';
import {
  addDays,
  arrivalCurve,
  dayFactor,
  estimateWaitMin,
  parkTimeToUtc,
  parkToday,
  queueLength,
} from './index.js';

describe('crowd model', () => {
  it('is zero when closed and peaks in the afternoon', () => {
    expect(arrivalCurve(8)).toBe(0);
    expect(arrivalCurve(22)).toBe(0);
    expect(arrivalCurve(16)).toBe(1);
    expect(arrivalCurve(13)).toBeLessThan(arrivalCurve(11)); // lunch dip
    expect(arrivalCurve(10.5)).toBeCloseTo(0.825);
  });
  it('makes weekends busier', () => {
    expect(dayFactor('2026-12-12')).toBe(1.25); // Saturday
    expect(dayFactor('2026-12-14')).toBe(0.85); // Monday
  });
  it('turns queues into waits', () => {
    expect(estimateWaitMin(0, 1200)).toBe(0);
    expect(estimateWaitMin(410, 1200)).toBe(21); // 410 people at 20/min
    expect(estimateWaitMin(queueLength(1200, 0.95, 1), 1200)).toBe(57);
  });
});

describe('park time', () => {
  it('converts park-local time to UTC', () => {
    expect(parkTimeToUtc('2026-12-12', '09:00', 'Asia/Kolkata').toISOString()).toBe(
      '2026-12-12T03:30:00.000Z',
    );
    expect(parkTimeToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe(
      '2026-07-01T13:00:00.000Z',
    ); // EDT
    expect(parkTimeToUtc('2026-12-01', '09:00', 'America/New_York').toISOString()).toBe(
      '2026-12-01T14:00:00.000Z',
    ); // EST
  });
  it('knows the park-local date', () => {
    expect(parkToday('Asia/Kolkata', new Date('2026-12-12T20:00:00Z'))).toBe('2026-12-13');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
