import { describe, expect, it } from 'vitest';
import { ReactionService } from '../src/marketdata/reaction.js';
import type { Candle } from '../src/kite/client.js';

const candle = (d: string, i: number, x: number): Candle => [`${d}T${String(9 + Math.floor((15 + i) / 60)).padStart(2, '0')}:${String((15 + i) % 60).padStart(2, '0')}:00+0530`, x, x + 1, x - 1, x, 1] as unknown as Candle;
const dayOf = (d: string, closes: number[]): Candle[] => closes.map((x, i) => candle(d, i, x));

describe('reach at any price', () => {
  // twelve past days that all climb one point a candle, and a flat today
  const past = Array.from({ length: 12 }, (_, k) => dayOf(`2026-03-${String(k + 2).padStart(2, '0')}`, Array.from({ length: 40 }, (_, i) => 100 + i)));
  const today = dayOf('2026-03-20', Array.from({ length: 20 }, () => 105));
  const svc = new ReactionService({
    history: { candles: async () => [...past.flat(), ...today] },
    tokens: () => ({ 'NIFTY 50': 1 }),
    levels: async () => ({ spot: 105, zones: [] }) as never,
  });

  it('says how often past days travelled up or down to a price, and which way it is', async () => {
    const r = await svc.reachAt({ name: 'NIFTY 50', day: '2026-03-20' }, [108, 99]);
    expect(r.days).toBe(12);
    const up = r.items.find((x) => x.price === 108)!;
    const dn = r.items.find((x) => x.price === 99)!;
    expect(up.up).toBe(true);
    expect(up.pct).toBe(100);
    expect(dn.up).toBe(false);
    expect(dn.pct).toBe(0);
  });

  it('ignores junk prices and repeats', async () => {
    const r = await svc.reachAt({ name: 'NIFTY 50', day: '2026-03-20' }, [108, 108, NaN, -5]);
    expect(r.items.length).toBe(1);
  });

  it('explains when there is no history', async () => {
    const none = new ReactionService({ history: { candles: async () => [] }, tokens: () => ({ 'NIFTY 50': 1 }), levels: async () => ({ spot: 105, zones: [] }) as never });
    const r = await none.reachAt({ name: 'NIFTY 50', day: '2026-03-20' }, [108]);
    expect(r.items).toEqual([]);
    expect(r.why).toMatch(/past candles/);
  });
});
