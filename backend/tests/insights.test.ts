import { describe, expect, it } from 'vitest';
import { dayMarkers, daysLike, estimateTicket, oiMovie } from '../src/engine/insights.js';
import { bsPrice } from '../src/engine/optionChain.js';
import type { Candle } from '../src/kite/client.js';

const at = (day: string, k: number): string => `${day}T${String(Math.floor((555 + k * 5) / 60)).padStart(2, '0')}:${String((555 + k * 5) % 60).padStart(2, '0')}:00+0530`;
const day = (d: string, closes: number[], open = closes[0]!, oi?: number[]): Candle[] =>
  closes.map((c, k) => {
    const o = k ? closes[k - 1]! : open;
    const x: Candle = [at(d, k), o, Math.max(o, c) + 1, Math.min(o, c) - 1, c, 100];
    if (oi) x.push(oi[k]!);
    return x;
  });

describe('option ticket', () => {
  const years = 7 / 365;
  const prem = (k: number): number => bsPrice(24000, k, years, 0.065, 0.14, true);
  it('a long call loses at the stop and gains more at the further target', () => {
    const e = estimateTicket([{ type: 'CE', side: 'BUY', strike: 24000, premium: prem(24000) }], { spot: 24000, years, multiplier: 75, entry: 24000, stop: 23900, t1: 24100, t2: 24200 })!;
    expect(e.stop.pnl).toBeLessThan(0);
    expect(e.t1!.pnl).toBeGreaterThan(0);
    expect(e.t2!.pnl).toBeGreaterThan(e.t1!.pnl);
    expect(e.netAtEntry).toBeCloseTo(prem(24000), 0);
  });
  it('a spread risks less at the stop than the single call, and a leg without a price gives no estimate', () => {
    const o = { spot: 24000, years, multiplier: 75, entry: 24000, stop: 23900, t1: 24100, t2: null };
    const single = estimateTicket([{ type: 'CE', side: 'BUY', strike: 24000, premium: prem(24000) }], o)!;
    const spread = estimateTicket([{ type: 'CE', side: 'BUY', strike: 24000, premium: prem(24000) }, { type: 'CE', side: 'SELL', strike: 24200, premium: prem(24200) }], o)!;
    expect(Math.abs(spread.stop.pnl)).toBeLessThan(Math.abs(single.stop.pnl));
    expect(estimateTicket([{ type: 'CE', side: 'BUY', strike: 24000, premium: null }], o)).toBeNull();
  });
});

describe('open-interest movie', () => {
  it('lines every strike up on the spot times and carries a missing slot forward', () => {
    const spot = day('2026-11-25', [100, 101, 102]);
    const cur = day('2026-11-25', [5, 5, 5], 5, [300000, 0, 500000]).filter((_, k) => k !== 1);
    const prev = day('2026-11-24', [5], 5, [200000]);
    const m = oiMovie([{ STRIKE: '100', currDataCE: cur, currDataPE: [], prevDataCE: prev, prevDataPE: prev }], spot, false);
    expect(m.times).toEqual(['09:15', '09:20', '09:25']);
    expect(m.ce[0]).toEqual([3, 3, 5]);
    expect(m.pe[0]).toEqual([2, 2, 2]);
    expect(m.prevCe).toEqual([2]);
  });
});

describe('days like today', () => {
  const rising = [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 112];
  it('finds the days with the same shape and counts how they finished', () => {
    const cs: Candle[] = [...day('2026-11-02', [100])];
    for (const d of ['03', '04', '05']) cs.push(...day(`2026-11-${d}`, rising.map((v) => v - 0), 100), ...[]);
    cs.push(...day('2026-11-06', [100, 90, 80, 70, 60, 50, 40, 30, 20, 15, 12, 10], 100));
    cs.push(...day('2026-11-09', rising.slice(0, 4), 100));
    const r = daysLike(cs, '2026-11-09', '09:30', { maxDistance: 100, limit: 3 })!;
    expect(r.matches.map((m) => m.day)).not.toContain('2026-11-06');
    expect(r.scanned).toBe(4);
    expect(r.similar!.n).toBe(3);
    expect(r.all!.down).toBeGreaterThan(0);
  });
});

describe('move markers', () => {
  it('marks the opening-range break, a level, a wall move and short covering', () => {
    const closes = [100, 99, 98, 98, 97, 97, 96, 99, 102, 104, 105, 106];
    const candles = day('2026-11-25', closes);
    const times = candles.map((c) => String(c[0]).slice(11, 16));
    const movie = { times, spot: closes, strikes: [100, 105], ce: [times.map((_, i) => (i < 5 ? 10 : 2)), times.map(() => 5)], pe: [times.map(() => 1), times.map(() => 1)], prevCe: [0, 0], prevPe: [0, 0], unit: 'lakh' as const };
    const futures = day('2026-11-25', closes, 100, closes.map((_, i) => (i < 7 ? 100000 : 100000 - (i - 6) * 1000)));
    const m = dayMarkers({ candles, levels: { aso: 103, bso: 90 }, movie, futures, news: [{ t: '09:41', title: 'RBI cuts' }, { t: '09:43', title: 'Banks rally' }, { t: '17:30', title: 'Evening story' }] });
    const tags = m.map((x) => x.tag);
    expect(tags).toContain('OR↑');
    expect(tags).toContain('ASO');
    expect(tags).toContain('CW');
    expect(tags).toContain('SC');
    expect(tags).toContain('N2');
    expect(m.filter((x) => x.kind === 'news')).toHaveLength(1);
    expect(tags).not.toContain('BSO');
    expect([...m].sort((a, b) => a.t.localeCompare(b.t))).toEqual(m);
  });
});
