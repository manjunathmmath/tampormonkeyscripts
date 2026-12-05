import { describe, expect, it } from 'vitest';
import { IndexSyncService } from '../src/marketdata/indexSync.js';

function setup() {
  const calls: Record<string, string> = { 'NIFTY 50': 'GO LONG', 'NIFTY BANK': 'GO LONG', SENSEX: 'GO LONG' };
  const prices: Record<string, number> = { 'NIFTY 50': 100, 'NIFTY BANK': 120, SENSEX: 100 };
  const store = new Map<string, unknown>();
  let time = '10:00';
  const s = new IndexSyncService({
    consensus: { load: async (r) => ({ outcome: calls[r.name]! }) },
    plan: async (r) => ({ ok: true, spot: prices[r.name], plan: { long: true, entryPx: 100, stop: 96, t1: { price: 112 } } }),
    guard: async () => false,
    candles: async () => [],
    store: { get: <T>(k: string) => store.get(k) as T, set: (k, v) => void store.set(k, v) },
    day: () => '2026-12-03',
    clock: () => ({ open: true, time }),
  });
  return { s, calls, prices, at: (t: string) => { time = t; } };
}

describe('index sync', () => {
  it('signals only for the index in its zone when all three agree, once', async () => {
    const { s } = setup();
    const v = await s.read();
    expect(v.side).toBe(1);
    expect(v.advice.find((a) => a.name === 'NIFTY BANK')!.why).toContain('not in its entry zone');
    expect(v.today.map((x) => x.name)).toEqual(['NIFTY 50', 'SENSEX']);
    expect((await s.read()).today).toHaveLength(2);
  });
  it('exits on two against while the all-three exit stays open', async () => {
    const { s, calls, prices, at } = setup();
    await s.read();
    calls['NIFTY BANK'] = 'GO SHORT';
    at('10:05');
    expect((await s.read()).today[0]!.exit2).toBeNull();
    calls.SENSEX = 'GO SHORT';
    prices['NIFTY 50'] = 98;
    at('10:10');
    const t = (await s.read()).today[0]!;
    expect(t.exit2).toMatchObject({ why: 'TWO AGAINST', r: -0.5 });
    expect(t.exit3).toBeNull();
    prices['NIFTY 50'] = 106;
    at('15:25');
    const v = await s.read();
    expect(v.today[0]!.exit3).toMatchObject({ why: 'DAY END', r: 1.5 });
    expect(v.summary.two.trades).toBe(v.summary.three.trades);
    expect(v.summary.two.trades).toBe(2);
  });
  it('does not signal when they disagree', async () => {
    const { s, calls } = setup();
    calls.SENSEX = 'WAIT';
    const v = await s.read();
    expect(v.side).toBe(0);
    expect(v.today).toEqual([]);
  });
});
