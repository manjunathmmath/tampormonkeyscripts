import { describe, expect, it } from 'vitest';
import { flowOf, groupRead, leanOf, type Read, aroundAtm } from './oiGroup';

const r = (score: number | null, weight: number | null = null, changePct: number | null = null): Read => ({ name: 'x', score, weight, changePct });

describe('option-flow group read', () => {
  it('words a score', () => {
    expect([leanOf(2), leanOf(1.9), leanOf(-2), leanOf(null)]).toEqual([1, 0, -1, 0]);
  });
  it('counts by weight, so one heavy stock outweighs two light ones', () => {
    const g = groupRead([r(-5, 12, -1), r(4, 3, 1), r(4, 3, 1), r(null, 9, 5)]);
    expect(g.lean).toBe(-1);
    expect(g.count).toEqual({ [-1]: 1, 0: 0, 1: 2 });
    expect(g.impact).toBeCloseTo(-0.06);
    expect(g.read).toBe(3);
  });
  it('is flat when neither side leads', () => {
    expect(groupRead([r(3), r(-3)]).lean).toBe(0);
    expect(groupRead([]).read).toBe(0);
  });
});

describe('calls against puts', () => {
  const row = (chgCE: string, chgPE: string, obvCE: number, obvPE: number) => ({ chgCE, chgPE, obvCE, obvPE });
  it('reads call writing and call selling as bearish', () => {
    const f = flowOf([row('30,000', '10,000', -20, 30)]);
    expect([f.oiLean, f.obvLean]).toEqual([-1, -1]);
  });
  it('reads put writing and call buying as bullish, and nothing as flat', () => {
    const f = flowOf([row('1', '9', 20, -5)]);
    expect([f.oiLean, f.obvLean]).toEqual([1, 1]);
    expect(flowOf([]).oiLean).toBe(0);
  });
});

describe('aroundAtm', () => {
  it('puts the at-the-money strike in the middle and leaves gaps where there is no strike', () => {
    const r = (strike: string, atm = false) => ({ strike, atm, chgCE: '1', chgPE: '-2', obvCE: 3, obvPE: null });
    const s = aroundAtm([r('200', true), r('100'), r('300')]);
    expect(s.map((x) => x?.strike ?? null)).toEqual([null, null, '100', '200', '300', null, null]);
    expect(s[3]!.chgPE).toBe(-2);
  });
});
