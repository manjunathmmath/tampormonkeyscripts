import { describe, expect, it } from 'vitest';
import { countOdds, splitDays } from '../src/engine/entryOdds.js';
import { EntryOddsService } from '../src/marketdata/entryOdds.js';
import type { Candle } from '../src/kite/client.js';

/** a day that climbs by `step` a candle, each candle 2 wide */
const day = (d: string, step: number, n = 40): Candle[] => Array.from({ length: n }, (_, i): Candle => {
  const c = 100 + i * step;
  return [`${d}T${String(9 + Math.floor((15 + i * 5) / 60)).padStart(2, '0')}:${String((15 + i * 5) % 60).padStart(2, '0')}:00+0530`, c, c + 1, c - 1, c, 0];
});

describe('entry odds', () => {
  it('counts target first in a rising day for a buy, stop first for a sell', () => {
    const days = [day('2026-11-30', 1)];
    const up = countOdds(days, true, 2, 2);
    expect(up.n).toBeGreaterThan(0);
    expect(up.wins).toBe(up.n);
    expect(up.avgR).toBe(1);
    const dn = countOdds(days, false, 2, 2);
    expect(dn.losses).toBe(dn.n);
  });
  it('counts neither when no level is reached and splits by day', () => {
    const flat = countOdds([day('2026-11-30', 0)], true, 5, 5);
    expect(flat.neither).toBe(flat.n);
    expect(splitDays([...day('2026-11-27', 1, 3), ...day('2026-11-30', 1, 3)])).toHaveLength(2);
  });
  it('builds a price ladder inside the stop and target, never using the day itself as a past case', async () => {
    const s = new EntryOddsService({
      tokens: () => ({ X: 1 }),
      history: { candles: async () => [...day('2026-11-30', 1), ...day('2026-12-01', 1)] },
      multiplier: () => 5, isMcx: () => true,
    });
    const r = await s.load({ name: 'X', day: '2026-12-01', long: true, price: 108, entry: 101, stop: 98, t1: 110 });
    expect(r.days).toBe(1);
    expect(r.rows.map((x) => x.label)).toEqual(['Price now', 'Gain = risk', 'Gain = 2 × risk', 'Planned entry']);
    expect(r.price15).toBeCloseTo(102.8);
    expect(r.costPoints).toBeGreaterThan(0);
  });
});
