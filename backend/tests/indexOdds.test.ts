import { describe, expect, it } from 'vitest';
import { indexOdds, nextDay, NEXT_MIN, IndexOddsService, wilson, type BreadthEntry } from '../src/marketdata/indexOdds.js';
import type { Candle } from '../src/kite/client.js';

const day = (i: number): string => new Date(Date.UTC(2020, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const make = (n: number, close: (i: number) => number): Candle[] => Array.from({ length: n }, (_, i) => { const c = close(i); return [`${day(i)}T00:00:00+0530`, c, c + 1, c - 1, c, 0]; });

describe('index odds', () => {
  it('counts follow-through in a steady rise, and needs enough history', () => {
    const o = indexOdds('X', make(600, (i) => 1000 + i * 3))!;
    expect(o.side).toBe('above');
    expect(o.horizons[0]!.any!.continued).toBe(100);
    expect(o.horizons[0]!.any!.reversed).toBe(0);
    expect(indexOdds('X', make(100, (i) => i))).toBeNull();
  });
  it('gives a range around a share', () => {
    const [lo, hi] = wilson(5, 10);
    expect(lo).toBeGreaterThan(20);
    expect(hi).toBeLessThan(80);
  });
  it('keeps one reading per day and fills in what happened later', async () => {
    const mem: Record<string, unknown> = {};
    const s = new IndexOddsService({ tokens: () => ({ 'NIFTY 50': 1 }), history: { candles: async () => make(20, (i) => 100 + i) }, store: { get: <T,>(k: string) => mem[k] as T, set: (k, v) => void (mem[k] = v) } });
    const e: BreadthEntry = { day: day(2), index: 'NIFTY 50', bull: 60, bear: 20, scanned: 90, earlyUp: 1, earlyDown: 0, lateUp: 0, lateDown: 0 };
    s.record(e);
    s.record({ ...e, bull: 70 });
    const log = await s.log(day(19));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ bull: 70, close: 102 });
    expect(log[0]!.after5).toBeCloseTo(4.9, 1);
    expect(log[0]!.after10).toBeCloseTo(9.8, 1);
  });
});

describe('next day', () => {
  it('counts what the following day did, and says no lean when it matches the usual', () => {
    const o = nextDay('X', make(600, (i) => 1000 + i * 3))!;
    expect(o.n).toBeGreaterThanOrEqual(NEXT_MIN);
    expect(o.up).toBe(100);
    expect(o.usualUp).toBe(100);
    expect(o.lean).toBe('none');
    expect(nextDay('X', make(100, (i) => i))).toBeNull();
  });
  it('never counts the last day, which has no next day yet', () => {
    const c = make(600, (i) => 1000 + i * 3);
    expect(nextDay('X', c)!.usualN).toBe(c.length - 1 - 200);
  });
});
