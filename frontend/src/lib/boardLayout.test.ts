import { describe, expect, it } from 'vitest';
import { fitLayout, moveBlock } from './boardLayout';

describe('my board layout', () => {
  it('starts with the first blocks on', () => {
    expect(fitLayout(null, ['a', 'b', 'c'], ['b'])).toEqual({ order: ['b', 'a', 'c'], on: ['b'] });
  });
  it('keeps a saved order, drops unknown blocks and adds new ones switched off', () => {
    expect(fitLayout({ order: ['c', 'gone', 'a'], on: ['c', 'gone'] }, ['a', 'b', 'c'], ['a'])).toEqual({ order: ['c', 'a', 'b'], on: ['c'] });
  });
  it('moves a block and stops at the ends', () => {
    const l = { order: ['a', 'b'], on: [] };
    expect(moveBlock(l, 'b', -1).order).toEqual(['b', 'a']);
    expect(moveBlock(l, 'a', -1)).toBe(l);
  });
});
