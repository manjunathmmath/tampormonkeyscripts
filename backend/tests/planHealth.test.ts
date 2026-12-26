import { describe, expect, it } from 'vitest';
import { planHealth, type HealthIn } from '../src/engine/planHealth.js';
import { PlanHealthService, reminderMinute } from '../src/marketdata/planHealth.js';

const base: HealthIn = { long: false, entry: 100, stop: 110, t1: 80, price: 98, candles: [], against: 0, futures: 0, entered: true, minutesIn: 5, best: 98, t1Hit: false };

describe('plan health rules (a short at 100, stop 110)', () => {
  const s = (x: Partial<HealthIn>): string => planHealth({ ...base, ...x }).status;
  it('names each state', () => {
    expect(s({})).toBe('ON TRACK');
    expect(s({ price: 106 })).toBe('GOING AGAINST YOU');
    expect(s({ price: 111 })).toBe('STOPPED');
    expect(s({ against: 2 })).toBe('TREND CHANGED');
    expect(s({ futures: 1 })).toBe('NOT CONFIRMING');
    expect(s({ minutesIn: 40, price: 99.5 })).toBe('NOT CONFIRMING');
    expect(s({ t1Hit: true, best: 78, price: 84 })).toBe('PROTECT PROFIT');
    expect(s({ entered: false, price: 98 })).toBe('WAITING');
    expect(s({ entered: false, price: 90 })).toBe('DO NOT CHASE');
    expect(s({ entered: false, t1: 94 })).toBe('POOR ENTRY');
    expect(s({ entered: false, against: 2 })).toBe('TREND CHANGED');
  });
  it('says when your own entry risks far more than it can make', () => {
    expect(s({ mine: true, entry: 82, price: 82, best: 82 })).toBe('POOR ENTRY');
    expect(s({ mine: true })).toBe('ON TRACK');
  });
  it('suggests booking some on your own entry after a level and a bounce', () => {
    const t = { mine: true, t1: 60, levels: [85], best: 84, price: 88 };
    expect(s(t)).toBe('BOOK SOME?');
    expect(s({ ...t, mine: false })).not.toBe('BOOK SOME?');
    expect(s({ ...t, levels: [70] })).not.toBe('BOOK SOME?');
    expect(s({ ...t, price: 85 })).not.toBe('BOOK SOME?');
  });
  it('sets the closing reminder by market and season', () => {
    expect(reminderMinute(false, '2026-12-21')).toBe(15 * 60 + 10);
    expect(reminderMinute(true, '2026-12-21')).toBe(23 * 60 + 40);
    expect(reminderMinute(true, '2026-06-15')).toBe(23 * 60 + 15);
  });
  it('sees a close beyond the average and the last swing', () => {
    const k = (h: number, l: number, c: number) => ['t', c, h, l, c] as const;
    const candles = [k(99, 97, 98), k(99, 97, 98), k(99, 97, 98), k(99, 97, 98), k(99, 97, 98), k(99, 97, 98), k(103, 98, 102)];
    expect(s({ price: 102, candles })).toBe('GOING AGAINST YOU');
  });
});

describe('plan health service', () => {
  const make = (prices: number[]) => {
    let i = 0;
    let now = Date.parse('2026-12-21T11:00:00+05:30');
    const mem = new Map<string, unknown>();
    const raised: string[] = [];
    const svc = new PlanHealthService({
      names: () => [{ name: 'NIFTY 50', mcx: false }],
      plan: async () => ({ ok: true, spot: prices[Math.min(i, prices.length - 1)]!, plan: { long: false, entryPx: 1000, stop: 1100, t1: { price: 800 } } }),
      lean: async () => -1,
      futures: async () => 0,
      candles: async () => [],
      store: { get: <T,>(k: string) => mem.get(k) as T | undefined, set: <T,>(k: string, v: T) => void mem.set(k, v), delete: (k: string) => void mem.delete(k) },
      raise: (x) => void raised.push(x.title),
      now: () => now,
    });
    const step = async (): Promise<void> => { await svc.tick(); i++; now += 30000; };
    return { svc, raised, step };
  };
  it('warns once when the trade goes against you after entry', async () => {
    const t = make([990, 1000, 1060, 1065, 1060]);
    for (let k = 0; k < 5; k++) await t.step();
    expect(t.raised).toEqual(['🟠 NIFTY 50: GOING AGAINST YOU']);
    expect(t.svc.view('NIFTY 50')!.events).toHaveLength(1);
  });
});
