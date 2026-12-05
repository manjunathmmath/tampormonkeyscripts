import { describe, expect, it } from 'vitest';
import { outlook, stabilise, type HoldMap, type OutlookInputs } from '../src/engine/outlook.js';

const zone = (price: number, strength: number) => ({ price, loP: price - 2, hiP: price + 2, strength, n: 1, items: [], dist: 0 });
const run = (zones: ReturnType<typeof zone>[], spot: number, net = 1): ReturnType<typeof outlook> =>
  outlook({ name: 'GOLDM', sr: { spot, zones } as never, consensus: { net, voting: 5, thin: false }, lx: null, finalVerdict: null, isIndex: false, candles: [], vix: null } as OutlookInputs);

describe('plan targets', () => {
  it('never sets a long target the price has already passed', () => {
    // the strong support is far below; there is a strong level between it and the price
    const p = run([zone(123013, 3), zone(123350, 3), zone(125200, 3)], 124615).plan!;
    expect(p.entryPx).toBeLessThan(124615);
    expect(p.t1?.price ?? Infinity).toBeGreaterThan(124615);
  });
  it('mirrors for a short', () => {
    const p = run([zone(100, 3), zone(96, 3), zone(80, 3)], 90, -1).plan!;
    expect(p.t1?.price ?? -Infinity).toBeLessThan(90);
  });
  it('does not carry a held plan into another day', () => {
    const map: HoldMap = {};
    const plan = (e: number) => ({ long: true, entryPx: e, stop: e - 5, t1: { price: e + 50 }, t2: null, risk: 5, reward: 50, rr: 10, atLevel: false, ent: { price: e } }) as never as Parameters<typeof stabilise>[1];
    stabilise('X', plan(100), false, 105, 0.1, { map, now: 0, active: true, day: 'd1' });
    const next = plan(200);
    stabilise('X', next, false, 105, 0.1, { map, now: 1000, active: true, day: 'd2' });
    expect(next.entryPx).toBe(200);
  });
});
