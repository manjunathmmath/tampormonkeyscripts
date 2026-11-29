import { describe, expect, it } from 'vitest';
import { buildupGroup, flowPoints, FutFlowService } from '../src/marketdata/futFlow.js';
import type { Candle } from '../src/kite/client.js';

const c = (t: string, close: number, oi?: number): Candle => [`2026-11-27T${t}:00+0530`, close, close, close, close, 1, oi];

describe('futures flow', () => {
  it('groups price with open interest and leaves small moves out', () => {
    expect([buildupGroup(1, 5), buildupGroup(-1, 5), buildupGroup(1, -5), buildupGroup(-1, -5), buildupGroup(0.1, 9), buildupGroup(2, 0.5)])
      .toEqual(['LONG_BUILD', 'SHORT_BUILD', 'SHORT_COVER', 'LONG_UNWIND', 'QUIET', 'QUIET']);
  });
  it('lines the premium up on the spot candle of the same time, in lots', () => {
    expect(flowPoints([c('09:15', 102, 750), c('09:20', 103, 900)], [c('09:15', 100)], 75)).toEqual([
      { t: '09:15', price: 102, oi: 10, premium: 2 },
      { t: '09:20', price: 103, oi: 12, premium: null },
    ]);
  });
  it('adds the near and next contract, so a rollover is not read as covering', async () => {
    const fut = (token: number, symbol: string, expiry: string) => ({ token, symbol, expiry, lotSize: 10, name: 'AAA', type: 'FUT', strike: 0 });
    let done: Promise<unknown> = Promise.resolve();
    const s = new FutFlowService({
      book: () => ({ futures: () => [fut(1, 'AAA26DECFUT', '2026-12-29'), fut(2, 'AAA27JANFUT', '2027-01-26')] }) as never,
      tokens: () => ({}), stocks: () => ['AAA'], isMcx: () => false,
      history: { candles: async (q) => [c('09:15', 100, q.token === 1 ? 1000 : 100)] },
      quote: async () => ({
        'NSE:AAA': { last_price: 101, ohlc: { close: 100 } },
        'NFO:AAA26DECFUT': { last_price: 102, oi: 600, volume: 50, ohlc: { close: 100 } },
        'NFO:AAA27JANFUT': { last_price: 103, oi: 600, ohlc: { close: 101 } },
      }),
      previousDay: () => '2026-11-26', day: () => '2026-11-27', background: (fn) => { const p = fn(); done = p; return p; },
    });
    expect(s.buildup().running).toBe(true);
    await done;
    expect(s.buildup().rows[0]).toMatchObject({ name: 'AAA', group: 'LONG_BUILD', oiPct: 9.09, changePct: 2, volumeLots: 5 });
  });
});
