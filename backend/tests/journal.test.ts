import { describe, expect, it } from 'vitest';
import { JournalService, pnlOf, rOf, statsOf, type Trade, type TradeRow } from '../src/marketdata/journal.js';
import type { KeyValueStore } from '../src/store/fileStore.js';

const mem = (): KeyValueStore => {
  const m = new Map<string, unknown>();
  return { get: <T,>(k: string) => m.get(k) as T | undefined, set: (k, v) => void m.set(k, v), delete: (k) => void m.delete(k) };
};
const NOW = Date.parse('2026-11-20T10:00:00+05:30');
const svc = (day: unknown[] = [], limits = { maxDailyLoss: 0, maxTrades: 0 }) => new JournalService({ store: mem(), positions: async () => ({ day }), limits: () => limits, now: () => NOW });
const base: Trade = { id: '1', day: '2026-11-20', time: '', symbol: 'X', side: 'long', qty: 10, entry: 100, exit: 110, stop: 95, pnlGiven: null, setup: '', mistake: '', note: '', source: 'manual' };

describe('journal', () => {
  it('works out P&L for both sides and the multiple of the risk', () => {
    expect(pnlOf(base)).toBe(100);
    expect(pnlOf({ ...base, side: 'short' })).toBe(-100);
    expect(rOf(base)).toBe(2);
    expect(pnlOf({ ...base, exit: null })).toBeNull();
    expect(rOf({ ...base, stop: null })).toBeNull();
  });

  it('adds up wins, losses and the deepest fall in order of time', () => {
    const row = (day: string, pnl: number): TradeRow => ({ ...base, id: day, day, pnl, gross: pnl, cost: 0, r: null });
    const s = statsOf([row('2026-11-03', -300), row('2026-11-02', 200), row('2026-11-04', 100)]);
    expect(s).toMatchObject({ trades: 3, wins: 2, losses: 1, pnl: 0, profitFactor: 1, maxDrawdown: 300 });
  });

  it('keeps notes when the same day is imported again, and skips open positions', async () => {
    const j = svc([
      { tradingsymbol: 'ABC', exchange: 'NSE', product: 'MIS', quantity: 0, buy_quantity: 5, buy_price: 10, sell_price: 12, pnl: 10 },
      { tradingsymbol: 'DEF', exchange: 'NSE', product: 'MIS', quantity: 5, buy_quantity: 5 },
    ]);
    expect(await j.importToday()).toEqual({ added: 1, updated: 0, stillOpen: 1 });
    j.save({ id: j.view().trades[0]!.id, note: 'chased', setup: 'breakout' });
    expect(await j.importToday()).toEqual({ added: 0, updated: 1, stillOpen: 1 });
    expect(j.view().trades[0]).toMatchObject({ note: 'chased', setup: 'breakout', pnl: 10, source: 'kite' });
  });

  it('raises the daily guard at the limits', () => {
    const j = svc([], { maxDailyLoss: 100, maxTrades: 2 });
    j.save({ symbol: 'x', side: 'long', qty: 10, entry: 100, exit: 90 });
    expect(j.view().guard).toMatchObject({ pnl: -100, trades: 1, lossHit: true, tradesHit: false });
  });

  it('takes charges off the result and shows what each mistake cost', () => {
    const j = new JournalService({ store: mem(), positions: async () => ({}), limits: () => ({ maxDailyLoss: 0, maxTrades: 0 }), charges: () => 40, now: () => NOW });
    j.save({ symbol: 'a', side: 'long', qty: 1, entry: 100, exit: 130, mistake: 'Chased', time: '09:40' });
    j.save({ symbol: 'b', side: 'long', qty: 1, entry: 100, exit: 300, charges: 10 });
    const v = j.view();
    expect(v.stats.pnl).toBe(180);
    expect(v.charges).toBe(50);
    expect(v.review.mistakes[0]).toMatchObject({ key: 'Chased', pnl: -10, winRate: 0 });
    expect(v.review.hours).toHaveLength(1);
    expect(v.review.weekdays[0]!.key).toBe('Friday');
  });

  it('refuses a trade without a symbol or with a bad number', () => {
    expect(() => svc().save({})).toThrow('symbol');
    expect(() => svc().save({ symbol: 'x', entry: 'abc' })).toThrow('entry');
  });
});
