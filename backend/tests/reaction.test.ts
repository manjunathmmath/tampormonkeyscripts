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

import { retraceLeg } from '../src/engine/reaction.js';
describe('retracement levels', () => {
  const c = (h: number, l: number): [string, number, number, number, number, number] => ['2026-12-10T09:15:00+0530', l, h, l, h, 1];
  it('measures pullbacks from the high of an up-move and keeps only levels not yet passed', () => {
    const day = [c(101, 100), c(103, 101), c(106, 103), c(110, 106), c(120, 110), c(130, 120)];
    const leg = retraceLeg(day as never, 125, 2)!;
    expect(leg.up).toBe(true);
    expect(leg.levels.map((l) => l.pct)).toEqual([38, 50, 62]);
    expect(Math.round(leg.levels[1]!.price)).toBe(115);
    // price already below the 38% level: that one is gone
    expect(retraceLeg(day as never, 117, 2)!.levels.map((l) => l.pct)).toEqual([50, 62]);
  });
  it('mirrors for a down-move and skips a small leg', () => {
    const day = [c(130, 129), c(129, 120), c(120, 110), c(110, 106), c(106, 103), c(103, 100)];
    const leg = retraceLeg(day as never, 105, 2)!;
    expect(leg.up).toBe(false);
    expect(leg.levels.every((l) => l.price > 105)).toBe(true);
    expect(retraceLeg(day as never, 105, 50)).toBeNull();
  });
});
