import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agreement, followUp, judge, screenRow, shortlist, trendOf, type JudgeIn } from '../src/engine/report.js';
import { ReportService, type ReportDeps } from '../src/marketdata/report.js';
import type { Candle } from '../src/kite/client.js';

const good: JudgeIn = {
  dir: 1, isIndex: false, consensus: { outcome: 'GO LONG', agree: 4, voting: 5, thin: false }, market: 'WAIT',
  plan: { long: true, entry: 100, stop: 98, t1: 104 }, spot: 100.2, candleRange: 1, turnover: 1e9, optionsTrade: true, fits: 'Long call: 2 lots', budget: 5000,
};
const c = (t: string, h: number, l: number, cl: number): Candle => [`2026-11-27T${t}:00+0530`, cl, h, l, cl, 1];

describe('report rules', () => {
  it('lists a name only when all seven checks pass', () => {
    expect(judge(good).call).toBe('TRADE');
    expect(judge({ ...good, spot: 101.5 }).call).toBe('WAIT');
    expect(judge({ ...good, market: 'GO SHORT' }).call).toBe('AVOID');
    expect(judge({ ...good, consensus: { outcome: 'WAIT', agree: 1, voting: 4, thin: false } }).call).toBe('AVOID');
    expect(judge({ ...good, plan: { long: true, entry: 100, stop: 99.5, t1: 100.4 }, fits: null }).call).toBe('AVOID');
    expect(judge({ ...good, spot: 105 }).checks.find((x) => x.key === 'entry')!.text).toContain('past the first target');
  });
  it('screens by zone, strength and the open, and keeps both sides in the shortlist', () => {
    const up = screenRow({ name: 'A', ltp: 103, open: 101, prevClose: 100, volume: 1e7, zone: 'AST' }, 0);
    const dn = screenRow({ name: 'B', ltp: 97, open: 99, prevClose: 100, volume: 1e7, zone: 'BST' }, 0);
    const thin = screenRow({ name: 'C', ltp: 103, open: 101, prevClose: 100, volume: 10, zone: 'AST' }, 0);
    expect([up.points, dn.points, up.dir, dn.dir]).toEqual([5, -5, 1, -1]);
    expect(shortlist([up, dn, thin], 4).map((x) => x.name)).toEqual(['A', 'B']);
  });
  it('follows a plan: stop first inside a candle, and a pullback entry that never comes', () => {
    const p = { dir: 1 as const, price: 100, entry: 100, stop: 98, t1: 104 };
    expect(followUp(p, [c('10:00', 105, 97, 101)]).outcome).toBe('STOPPED');
    expect(followUp(p, [c('10:00', 104.5, 99, 104)]).outcome).toBe('TARGET');
    expect(followUp({ ...p, price: 102 }, [c('10:00', 103, 101, 102)]).outcome).toBe('NOT ENTERED');
  });
});

describe('daily trend', () => {
  it('labels agreement without changing the result', () => {
    const up = trendOf({ verdict: 'STRONG BUY', convictionPct: 70, since: { label: 'EARLY' } });
    const dn = trendOf({ verdict: 'SHORT forming', convictionPct: 50, since: null });
    expect([up.dir, dn.dir, trendOf({ verdict: 'WATCH', convictionPct: null, since: null }).dir]).toEqual([1, -1, 0]);
    expect([agreement(1, up), agreement(1, dn), agreement(1, null)]).toEqual(['WITH', 'AGAINST', 'NONE']);
  });
});

describe('report service', () => {
  const deps = (time: string, sent: string[]): ReportDeps => ({
    dataDir: mkdtempSync(join(tmpdir(), 'rep-')),
    stocks: () => ['AAA'], tokens: () => ({ AAA: 1, 'NIFTY 50': 2 }),
    quote: async (keys) => Object.fromEntries(keys.map((k) => [k, { last_price: k === 'NSE:AAA' ? 103 : 100, volume: 1e7, ohlc: { open: 101, high: 104, low: 99, close: 100 } }])),
    zones: () => ({ AAA: 'AST' }), scan: () => undefined,
    history: { candles: async () => [c('09:15', 101, 100, 100.5), c('09:20', 102, 101, 101.5)] },
    consensus: { load: async () => ({ outcome: 'GO LONG', agree: 4, voting: 5, thin: false, net: 0.8 }) },
    oi: { analyse: async () => ({ walls: { resistance: [], support: [] }, maxPain: null, pcr: '1', oiScore: 1 }) },
    plan: async () => ({ ok: true, spot: 103, plan: { long: true, entryPx: 103, stop: 101, t1: { price: 107 }, t2: null, rr: 2 } }),
    size: () => ({ budget: 5000, capital: 500000, futures: { multiplier: 100 }, kind: 'stock' }),
    ticket: async () => ({ options: [{ label: 'Long call', lotsAtWorst: 2, maxLoss: 2000, estimate: {}, legs: [{ side: 'BUY', strike: 100, type: 'CE' }] }] }) as never,
    positional: async (_day, names, onEach) => names.forEach((n) => onEach(n, { verdict: 'SELL', convictionPct: 60, since: null })), previousDay: () => '2026-11-26',
    news: async () => ({ events: [], heads: [] }), expiryToday: () => [], day: () => '2026-11-27',
    clock: () => ({ today: '2026-11-27', time }), background: (fn) => fn(), notify: async (t) => void sent.push(t), sleep: async () => undefined,
  });

  it('runs the stage that is due, once, and sends the full report', async () => {
    const sent: string[] = [];
    const s = new ReportService(deps('09:50', sent));
    await s.tick();
    const r = s.load('2026-11-27')!;
    expect(r.picks).toEqual(['AAA']);
    expect(r.names[0]!.size!.options[0]!.lots).toBe(2);
    expect(sent).toHaveLength(1);
    expect(r.names[0]!.agree).toBe('AGAINST');
    expect(sent[0]).toContain('AGAINST the daily trend');
    await s.tick();
    expect(sent).toHaveLength(1);
  });
  it('does nothing before 9:21', async () => {
    const s = new ReportService(deps('09:10', []));
    await s.tick();
    expect(s.load('2026-11-27')).toBeNull();
  });
});
