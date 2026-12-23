import { describe, expect, it } from 'vitest';
import { swingRule } from '../src/engine/swingRule.js';
import type { DCandle } from '../src/engine/positional.js';

const make = (n: number, f: (i: number) => number): DCandle[] => Array.from({ length: n }, (_, i) => [`d${i}`, f(i), f(i) * 1.01, f(i) * 0.99, f(i)] as DCandle);

describe('swing rule', () => {
  it('rates a steady rise as a buy and finds its past trades reached the target', () => {
    const r = swingRule(make(700, (i) => 100 * 1.0022 ** i), null)!;
    expect(['BUY', 'WAIT_BUY']).toContain(r.call);
    expect(r.stop!).toBeLessThan(r.entry!);
    expect(r.target!).toBeGreaterThan(r.entry!);
    expect(r.any.n).toBeGreaterThan(5);
    expect(r.any.target + r.any.stop).toBeLessThanOrEqual(r.any.n);
    // every rule trade falls in exactly one timing group
    expect(Object.values(r.timing).reduce((a, t) => a + t.n, 0)).toBe(r.rule.n);
  });
  it('waits when the price has run far from its average', () => {
    const r = swingRule(make(700, (i) => (i < 660 ? 100 * 1.002 ** i : 100 * 1.002 ** 660 * 1.012 ** (i - 660))), null)!;
    expect(r.call).toBe('WAIT_BUY');
    expect(r.entry!).toBeLessThan(100 * 1.002 ** 660 * 1.012 ** 39);
  });
  it('mirrors a steady fall, says nothing on a flat line and needs enough history', () => {
    expect(['SELL', 'WAIT_SELL']).toContain(swingRule(make(700, (i) => 1000 * 0.998 ** i), null)!.call);
    expect(swingRule(make(700, () => 100), null)!.call).toBe('NONE');
    expect(swingRule(make(100, (i) => i + 1), null)).toBeNull();
  });
});
