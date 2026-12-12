import { describe, expect, it } from 'vitest';

import { dropColumn } from './drop';

describe('kanban drop column', () => {
  it('stays put for small drags and moves past half a column', () => {
    expect(dropColumn(0, 40, 300, 3)).toBe(0);
    expect(dropColumn(0, 160, 300, 3)).toBe(1);
    expect(dropColumn(1, -200, 300, 3)).toBe(0);
  });
  it('clamps to the board', () => {
    expect(dropColumn(2, 900, 300, 3)).toBe(2);
    expect(dropColumn(0, -900, 300, 3)).toBe(0);
  });
});
