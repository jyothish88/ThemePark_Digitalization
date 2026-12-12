import { describe, expect, it } from 'vitest';
import { waitBand } from './wait';

describe('waitBand', () => {
  it('uses the guide thresholds and greys out anything not open', () => {
    expect(waitBand(14)).toBe('low');
    expect(waitBand(15)).toBe('mid');
    expect(waitBand(45)).toBe('mid');
    expect(waitBand(46)).toBe('high');
    expect(waitBand(5, 'PAUSED')).toBe('none');
    expect(waitBand(null)).toBe('none');
  });
});
