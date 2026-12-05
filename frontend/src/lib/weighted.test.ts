import { describe, expect, it } from 'vitest';
import { dirOf, indexVerdict, timingBreakdown, weighIndex } from './weighted';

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

describe('index verdict', () => {
  const read = (weights: Record<string, number>, rows: [string, string, string][]) => {
    const s = weighIndex(weights, rows.map(([n, v]) => r(n, v)));
    return indexVerdict(s, timingBreakdown(s, rows.map(([name, , label]) => ({ name, since: { label } }))), null, false);
  };
  it('favours a side only when it has the weight and is not late', () => {
    expect(read({ A: 70, B: 30 }, [['A', 'BUY', 'EARLY'], ['B', 'WATCH', '']]).title).toBe('Favour longs');
    expect(read({ A: 70, B: 30 }, [['A', 'SELL', 'MID'], ['B', 'WATCH', '']]).title).toBe('Favour shorts');
    expect(read({ A: 70, B: 30 }, [['A', 'BUY', 'LATE'], ['B', 'WATCH', '']]).title).toBe('Up, but late');
  });
  it('says the rise is tiring when much of the weight is topping, else no trade', () => {
    const top = 'CAUTION — NO SHORT, trim longs (Stage 3 topping)';
    expect(read({ A: 40, B: 25, C: 35 }, [['A', top, ''], ['B', 'BUY', 'LATE'], ['C', 'WATCH', '']]).title).toBe('Rise is tiring: do not add');
    expect(read({ A: 20, B: 80 }, [['A', 'BUY', 'LATE'], ['B', 'WATCH', '']]).title).toBe('No swing trade');
  });
  it('gives no verdict on a thin scan', () => {
    expect(read({ A: 40, B: 60 }, [['A', 'BUY', 'EARLY']]).title).toBe('No verdict yet');
  });
});
