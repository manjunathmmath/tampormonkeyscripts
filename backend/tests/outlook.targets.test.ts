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

describe('smallest stop in the first minutes', () => {
  const zone = (price: number, strength: number) => ({ price, strength, items: [], loP: price, hiP: price, n: 1, dist: 0, hasWall: false });
  const run = (originalTargets: boolean) => outlook({
    name: 'X', sr: { spot: 2915, zones: [zone(2925, 3), zone(2885, 3)] } as never, consensus: { net: -1, voting: 3, thin: false }, lx: null, isIndex: false,
    candles: [['2026-11-20T09:15:00+0530', 2945, 2946, 2912, 2915, 1]], originalTargets,
  });

  it('uses the opening candle when it is the only one', () => {
    expect(run(false).plan!.risk).toBe(34);
    expect(run(false).plan!.widened).toBe(true);
    expect(run(true).plan!.risk).toBeLessThan(10);
  });
});

describe('wider minimum stop', () => {
  const zone = (price: number, strength: number) => ({ price, strength, items: [], loP: price, hiP: price, n: 1, dist: 0, hasWall: false });
  const run = (wideStop: boolean, spot = 2915, zones = [zone(2916, 3)]) => outlook({
    name: 'X', sr: { spot, zones } as never, consensus: { net: -1, voting: 3, thin: false }, lx: null, isIndex: false,
    candles: [['2026-11-20T09:15:00+0530', spot, spot + 4, spot - 6, spot, 1]], wideStop,
  }).plan!;

  it('uses 2.5 ranges only when it is on', () => {
    expect(run(true).risk).toBe(25);
    expect(run(false).risk).toBeLessThan(25);
  });
  it('gives targets at 2 and 3 times the risk when no level is ahead', () => {
    const p = run(true);
    expect(p.t1?.price).toBe(p.entryPx - 50);
    expect(p.t2?.price).toBe(p.entryPx - 75);
    expect(run(false).t1).toBeNull();
  });
  it('marks a far entry', () => {
    expect(run(true, 2915, [zone(3100, 3)]).tooFar).toBe(true);
    expect(run(true).tooFar).toBeUndefined();
  });
});
