import { describe, expect, it } from 'vitest';
import { InstrumentBook, parseInstrumentsCsv } from '../src/instruments/book.js';
import type { Candle } from '../src/kite/client.js';
import { TimelineService } from '../src/marketdata/timeline.js';

const D = '2026-11-20';
const P = '2026-11-19';
const hm = (i: number): string => `${String(9 + Math.floor((15 + i * 5) / 60)).padStart(2, '0')}:${String((15 + i * 5) % 60).padStart(2, '0')}`;
const strikes = Array.from({ length: 21 }, (_, i) => 23500 + i * 50);
const CSV = [
  'instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange',
  ...strikes.flatMap((s) => [`${s * 10 + 1},1,NIFTY26N24${s}CE,"NIFTY",0,2026-11-24,${s},0.05,75,CE,NFO-OPT,NFO`, `${s * 10 + 2},1,NIFTY26N24${s}PE,"NIFTY",0,2026-11-24,${s},0.05,75,PE,NFO-OPT,NFO`]),
  '999,1,NIFTY26NOVFUT,"NIFTY",0,2026-11-26,0,0.05,75,FUT,NFO-FUT,NFO',
].join('\n');

describe('timeline rebuild', () => {
  it('replays a whole day on one read of each series, using nothing from later in the day', async () => {
    const book = new InstrumentBook(parseInstrumentsCsv(CSV), D);
    const asked: string[] = [];
    const price = (i: number): number => 24000 + i * 3;
    const history = {
      candles: async (q: { token: number; interval: string; from: string; to: string; oi?: boolean; asOf?: string }): Promise<Candle[]> => {
        asked.push(`${q.token}|${q.interval}|${q.oi ? 1 : 0}|${q.from}|${q.to}`);
        expect(q.asOf).toBeUndefined();
        const oi = q.oi ? [1000000] : [];
        if (q.interval === 'day') return [[`${P}T00:00:00+0530`, 23990, 24010, 23970, 23990, 100, ...oi] as unknown as Candle];
        return Array.from({ length: 75 }, (_, i) => {
          const base = q.token === 256265 || q.token === 999 ? price(i) : q.token === 264969 ? 13 : 100 + (q.token % 10 === 1 ? i : -i) * 0.2;
          return [`${D}T${hm(i)}:00+0530`, base, base + 4, base - 4, base + 2, 1000 + i, ...(q.oi ? [1000000 + i * 5000] : [])] as unknown as Candle;
        });
      },
    };
    const s = new TimelineService({
      history, book: () => book, tokens: () => ({ 'NIFTY 50': 256265, 'INDIA VIX': 264969 }), isMcx: () => false, holidays: () => new Set(),
      strikeDiffs: () => ({ 'NIFTY 50': '50,100' }), scanZone: () => undefined, vol: { get: async () => ({ value: 15 }) } as never,
      orders: async () => [], background: (fn) => fn(), clock: () => ({ today: '2026-11-23', time: '10:00' }),
    });
    expect(s.view('NIFTY 50', D).state).toBe('building');
    await s.idle();
    const v = s.view('NIFTY 50', D);
    expect(v.error).toBeUndefined();
    expect(v.state).toBe('ready');
    expect(v.total).toBe(75);
    expect(v.done).toBe(75);
    // every series was asked of the history exactly once
    expect(new Set(asked).size).toBe(asked.length);
    expect(v.events.some((e) => e.group === 'price')).toBe(true);
    expect(v.events.some((e) => e.group === 'signals')).toBe(true);
    // the first read of the day saw only the first candle
    const first = v.events.filter((e) => e.group === 'signals').pop()!;
    expect(first.t).toBe('09:20');
    console.log(`[timeline] ${v.total} steps in ${v.seconds}s, ${v.fetched} series, ${v.events.length} events; call ${v.call}`);
  }, 120_000);
});
