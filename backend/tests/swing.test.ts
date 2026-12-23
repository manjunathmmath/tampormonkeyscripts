import { describe, expect, it } from 'vitest';
import { swingIdeas, type SwingIn } from '../src/engine/swing.js';
import { SwingService } from '../src/marketdata/swing.js';

const row = (name: string, x: Partial<SwingIn> = {}): SwingIn => ({ name, verdict: 'STRONG BUY', ltp: 100, entry: 100, stop: 90, target: 125, riskReward: 2.5, convictionPct: 80, since: { label: 'EARLY', days: 3 }, ...x });
const money = { capital: 100000, riskAmount: 1000 };

describe('swing picks', () => {
  it('takes only strong signals, skips late and poor ones, and sizes by risk', () => {
    const out = swingIdeas([row('A'), row('B', { since: { label: 'LATE', days: 40 } }), row('C', { riskReward: 1 }), row('D', { verdict: 'BUY (awaiting overlay confirmation)' }), row('E', { ltp: 110 }),
      row('S', { verdict: 'STRONG SELL', stop: 110, target: 75 })], money, () => 50);
    expect(out.map((i) => i.name).sort()).toEqual(['A', 'B', 'C', 'E', 'S']);
    expect(out.filter((i) => i.pick).map((i) => i.name).sort()).toEqual(['A', 'E', 'S']);
    expect(out.find((i) => i.name === 'A')!.size!.qty).toBe(100);
    expect(out.find((i) => i.name === 'E')!.action).toContain('WAIT');
    expect(out.find((i) => i.name === 'S')!.size!.lots).toBe(2);
    const big = swingIdeas([row('S', { verdict: 'STRONG SELL', stop: 110, target: 75 })], money, () => 5000)[0]!;
    // how much to risk is the user's call: a big lot never drops a pick
    expect(big.pick).toBe(true);
  });
  it('works out the last complete day, and reports what dropped out', () => {
    let now = Date.parse('2026-12-21T09:00:00+05:30');
    let rows = [row('A')];
    let day = '2026-12-18';
    const mem = new Map<string, unknown>();
    const told: string[] = [];
    const svc = new SwingService({
      scanner: { get: () => ({ day, asOf: null, running: false, total: 1, done: 1, current: null, error: null, rows: rows as never, market: null as never }), start: () => null as never, cancel: () => undefined },
      names: () => ['A'], holidays: () => new Set(), ready: () => true, money: () => money, lotSize: () => 50,
      store: { get: <T,>(k: string) => mem.get(k) as T | undefined, set: <T,>(k: string, v: T) => void mem.set(k, v), delete: (k: string) => void mem.delete(k) },
      announce: (_t, text) => void told.push(text),
      now: () => now,
    });
    expect(svc.lastDay()).toBe('2026-12-18');
    svc.tick();
    svc.tick();
    expect(told).toHaveLength(1);
    now = Date.parse('2026-12-21T16:00:00+05:30');
    day = '2026-12-21';
    rows = [row('A', { verdict: 'WATCH' })];
    svc.tick();
    expect(told[1]).toContain('No longer qualifies: A');
    expect(svc.view().dropped).toHaveLength(1);
  });
});
