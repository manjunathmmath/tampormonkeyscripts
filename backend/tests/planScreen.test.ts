import { describe, expect, it } from 'vitest';
import { PlanScreenService } from '../src/marketdata/planScreen.js';

const quote = (ltp: number, open: number) => ({ last_price: ltp, volume: 1e6, ohlc: { open, close: 100 } });

describe('plan board screen', () => {
  it('keeps both sides, leaves out B/W and ranks by strength', async () => {
    const zones: Record<string, string> = { UP: 'AST', UP2: 'ASO', DN: 'BST', MID: 'B/W' };
    const s = new PlanScreenService({
      stocks: () => Object.keys(zones), zones: () => zones, scan: () => undefined,
      quote: async () => ({ 'NSE:NIFTY 50': quote(100, 100), 'NSE:UP': quote(103, 101), 'NSE:UP2': quote(101, 100), 'NSE:DN': quote(97, 99), 'NSE:MID': quote(105, 100) }),
    });
    const r = await s.load('2026-12-02');
    expect(r.picks.map((x) => x.name)).toEqual(['UP', 'UP2', 'DN']);
    expect(r.rest).toEqual([]);
  });
  it('starts the 9:15 scan and says so when it has not run', async () => {
    let started = '';
    const s = new PlanScreenService({ stocks: () => ['A', 'B'], zones: () => ({}), scan: (d) => void (started = d), quote: async () => ({}) });
    expect((await s.load('2026-12-02')).scanning).toBe(true);
    expect(started).toBe('2026-12-02');
  });
});
