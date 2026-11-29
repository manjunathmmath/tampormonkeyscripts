import { describe, expect, it } from 'vitest';
import { dirOf, timingBreakdown, weighIndex } from './weighted';

const r = (name: string, verdict: string) => ({ name, verdict, convictionPct: 60 });

describe('weighted positional view', () => {
  it('counts by weight, not by number of names', () => {
    const s = weighIndex({ BIG: 60, A: 20, B: 20 }, [r('BIG', 'STRONG BUY'), r('A', 'SELL'), r('B', 'SELL')]);
    expect([s.label, Math.round(s.bull), Math.round(s.bear)]).toEqual(['Mixed', 60, 40]);
    expect(s.rows[0]!.name).toBe('BIG');
  });
  it('says so when too little of the weight is scanned', () => {
    const s = weighIndex({ BIG: 60, A: 40 }, [r('A', 'BUY')]);
    expect(s.label).toBe('Too little scanned');
    expect(Math.round(s.scanned)).toBe(40);
  });
  it('does not read a caution or watch verdict as a direction', () => {
    expect([dirOf('CAUTION — NO SHORT, trim longs'), dirOf('WATCH — LONG forming'), dirOf('SHORT forming'), dirOf('BUY')]).toEqual([0, 0, -1, 1]);
  });
});

describe('timing breakdown', () => {
  it('splits directional stocks by timing and weight', () => {
    const s = weighIndex({ A: 60, B: 30, C: 10 }, [r('A', 'BUY'), r('B', 'SELL'), r('C', 'WATCH')]);
    const t = timingBreakdown(s, [{ name: 'A', since: { label: 'LATE' } }, { name: 'B', since: { label: 'EARLY' } }, { name: 'C', since: null }]);
    expect(t.find((x) => x.label === 'LATE')).toMatchObject({ up: 1, down: 0, upWeight: 60 });
    expect(t.find((x) => x.label === 'EARLY')).toMatchObject({ up: 0, down: 1, downWeight: 30 });
    expect(t.reduce((a, x) => a + x.up + x.down, 0)).toBe(2);
  });
});
