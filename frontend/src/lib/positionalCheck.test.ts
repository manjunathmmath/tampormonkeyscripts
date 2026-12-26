import { describe, expect, it } from 'vitest';
import { agreement, explain, sideOf, timing, type Deep } from './positionalCheck';

const row = {
  name: 'X', verdict: 'STRONG BUY', convictionPct: 70, ltp: 100, entry: 100, stop: 95, target: 110, relStrength: 4, trendScore: 1, breakoutScore: 1, oiScore: 1, curveScore: 0, overlayTotal: 3, agree: true,
  primary: { ok: true, dir: 1, label: 'STAGE 2', tt: { ok: true, rulesPassed: 8, rulesTotal: 8 }, stage: { ok: true, stage: 2, label: 'Stage 2' } },
  since: { label: 'EARLY', days: 5, favPct: 2, advice: '' }, stats: { cur: { dir: -1, len: 2 } },
} as unknown as Deep;

describe('positional checklists', () => {
  it('counts what agrees with a long', () => {
    expect(agreement(row, { net: 0.5, buy: 10, sell: 2, label: 'BULLISH' }).word).toBe('Favourable');
    expect(timing(row).word).toBe('Good time to enter');
  });
  it('calls only a stretched price stretched', () => {
    const mark = (note: string) => timing({ ...row, extensionNote: note } as Deep).marks.find((m) => m.label === 'Extension')!.s;
    expect(mark('in buy zone (not extended)')).toBe(1);
    expect(mark('EXTENDED (>25% above 50-day SMA)')).toBe(-1);
  });
  it('never calls a late view a good time', () => {
    const t = timing({ ...row, since: { label: 'LATE', days: 120, favPct: 30, advice: '' } } as Deep);
    expect(t.word).toBe('Late, wait for a pullback');
    expect(t.pct).toBeLessThan(50);
  });
  it('gives topping no direction', () => {
    const t = { ...row, primary: { ok: true, dir: -0.3, label: 'topping' } } as Deep;
    expect(sideOf(t)).toBe(0);
    expect(agreement(t, { net: 0, buy: 0, sell: 0, label: 'MIXED' }).pct).toBeNull();
  });
  it('ends with a bottom line', () => {
    expect(explain(row).at(-1)!.title).toBe('Bottom line');
  });
});
