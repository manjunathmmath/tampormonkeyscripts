import { describe, expect, it } from 'vitest';
import { marketAgreement, marketHeadline, movers, nearLevels, whatChanges } from './now';

describe('market headline', () => {
  it('names the side only when the stocks agree with the indices', () => {
    expect(marketHeadline([0.9, 1.3, 0.96], 140, 70).title).toBe('Strongly up');
    expect(marketHeadline([0.5], 60, 150).title).toBe('Indices up, most stocks are not');
    expect(marketHeadline([-0.4], 50, 160).title).toBe('Down');
    expect(marketHeadline([0.05], 100, 110).title).toBe('Flat, no clear side');
    expect(marketHeadline([], 0, 0).title).toContain('Reading');
  });
});

describe('levels and what changes the call', () => {
  const f = (n: number): string => String(n);
  it('takes the nearest zone with two reasons on each side', () => {
    expect(nearLevels([{ price: 101, strength: 1 }, { price: 103, strength: 2 }, { price: 99, strength: 1 }], 100)).toEqual({ res: 103, sup: 99 });
  });
  it('words the change by the call', () => {
    expect(whatChanges({ call: 'WAIT — Dead Zone', band: { lo: 90, hi: 110, broken: null }, res: null, sup: null, stop: null }, f)).toContain('above 110 or below 90');
    expect(whatChanges({ call: 'GO LONG', band: null, res: 110, sup: 95, stop: 92 }, f)).toContain('wrong below 92');
    expect(whatChanges({ call: 'GO SHORT', band: null, res: 110, sup: 95, stop: null }, f)).toContain('wrong above 110');
    expect(whatChanges({ call: 'WAIT', band: null, res: 110, sup: 95, stop: null }, f)).toContain('above 110 or below 95');
  });
});

describe('movers', () => {
  it('ranks stocks by the index points they add or take', () => {
    const m = movers({ A: 50, B: 10, C: 40 }, [{ name: 'A', ltp: 101, prev: 100 }, { name: 'B', ltp: 110, prev: 100 }, { name: 'C', ltp: 98, prev: 100 }], 10000);
    expect(m.up.map((x) => x.name)).toEqual(['B', 'A']);
    expect(Math.round(m.dn[0]!.points)).toBe(-80);
  });
});

describe('market score against the index calls', () => {
  const calls = (...c: string[]) => c.map((call, i) => ({ name: `I${i}`, call }));
  it('only gives a side when they agree', () => {
    expect(marketAgreement('STRONG BUY', calls('GO LONG', 'GO LONG')).tone).toBe('up');
    expect(marketAgreement('BUY', calls('GO LONG', 'WAIT — Dead Zone')).text).toContain('with I0');
    expect(marketAgreement('BUY', calls('GO SHORT', 'GO LONG')).text).toContain('Conflict');
    expect(marketAgreement('SELL', calls('WAIT')).text).toContain('no index confirms');
    expect(marketAgreement('WAIT', calls('GO LONG')).text).toContain('going it alone');
    expect(marketAgreement('NO TRADE', calls('GO LONG')).text).toContain('market guard is on');
  });
});
