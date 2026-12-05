import { describe, expect, it } from 'vitest';
import { isStale, ratioAt, sortCards, type CardKey } from './planBoard';

const c = (state: CardKey['state'], passed: number, away: number, order: number): CardKey => ({ state, passed, away, order, long: true, inZone: false });

describe('plan board', () => {
  it('puts the readiest and nearest plans first, then waiting, then no plan', () => {
    const s = sortCards([c('none', 0, Infinity, 0), c('plan', 2, 0.01, 1), c('waiting', 0, Infinity, 2), c('plan', 4, 0.05, 3), c('plan', 2, 0.001, 4)]);
    expect(s.map((x) => x.order)).toEqual([3, 4, 1, 2, 0]);
  });
  it('shows how poor a late entry is', () => {
    expect(ratioAt(156817, 156225, 159185, true)).toBeCloseTo(4);
    expect(ratioAt(158453, 156225, 159185, true)!).toBeLessThan(0.4);
    expect(ratioAt(156000, 156225, 159185, true)).toBeNull();
    expect(ratioAt(100, 102, 92, false)).toBe(4);
  });
  it('reads again when old and the market is open', () => {
    const r = { at: 0, key: 'k', err: null };
    expect(isStale(undefined, 'k', 0, true)).toBe(true);
    expect(isStale(r, 'k', 13 * 60000, true)).toBe(true);
    expect(isStale(r, 'k', 13 * 60000, false)).toBe(false);
    expect(isStale(r, 'other', 0, false)).toBe(true);
  });
});
