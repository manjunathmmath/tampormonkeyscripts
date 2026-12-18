import { describe, expect, it } from 'vitest';
import { holdRates, recordedHoldRates, reachRate, pct } from '../src/engine/reaction.js';
import type { Candle } from '../src/kite/client.js';

// a candle: [time, open, high, low, close, volume]
const c = (d: string, i: number, o: number, h: number, l: number, cl: number): Candle => [`${d}T09:${String(15 + i).padStart(2, '0')}:00+0530`, o, h, l, cl, 1] as unknown as Candle;
const day = (d: string, closes: number[], rng = 2): Candle[] => closes.map((x, i) => c(d, i, x, x + rng / 2, x - rng / 2, x));

describe('reaction odds', () => {
  it('reach counts days that travelled the distance after the same candle', () => {
    const up = day('2026-01-01', Array.from({ length: 20 }, (_, i) => 100 + i)); // keeps rising
    const flat = day('2026-01-02', Array.from({ length: 20 }, () => 100));
    const r = reachRate([up, flat], 14, 2, true);
    expect(r.n).toBe(2);
    expect(r.hit).toBe(1);
  });
  it('hold: a touch of yesterday high that falls away counts as turned back, one that rallies on counts as broken', () => {
    const prev = day('2026-01-01', [100, 101, 102, 103, 104, 103, 102, 101, 100, 100]); // high about 105
    // approach from below to ~105 then fall 10 points
    const turned = day('2026-01-02', [100, 101, 102, 103, 104, 105, 104, 100, 96, 92]);
    // approach and rally through
    const broke = day('2026-01-03', [100, 101, 102, 103, 104, 105, 108, 112, 116, 120]);
    const h = holdRates([prev, turned, prev, broke]);
    const r = h['Prev-day high'].res;
    expect(r.n).toBe(2);
    expect(r.hit).toBe(1);
  });
  it('a figure needs enough cases', () => {
    expect(pct({ n: 3, hit: 2 })).toBeNull();
    expect(pct({ n: 10, hit: 6 })).toBe(60);
  });
});

describe('recorded levels', () => {
  const rising = day('2026-01-02', [100, 101, 102, 103, 104, 105, 104, 100, 96, 92]);
  it('counts a call wall that price touched and fell from, using only what was saved by then', () => {
    expect(recordedHoldRates([{ candles: rising, marks: [{ t: '09:15', res: 105 }] }])['OI wall'].res).toEqual({ n: 1, hit: 1 });
    expect(recordedHoldRates([{ candles: rising, marks: [{ t: '09:30', res: 105 }] }])['OI wall'].res).toEqual({ n: 0, hit: 0 });
  });
});
