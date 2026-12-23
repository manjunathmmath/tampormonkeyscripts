import { describe, expect, it } from 'vitest';
import { fresh, step, tally, type TradeInput, type TradeState } from '../src/engine/tradeNow.js';

const M = 300000;
const plan = { long: true, entry: 100, stop: 90, t1: 130 };
const base: TradeInput = { now: 10 * M, hm: '10:00', price: 105, lean: 1, futures: 1, same: 2, plan, candles: [{ t: 9 * M, low: 104, high: 106, close: 105 }] };
const run = (s: TradeState, patch: Partial<TradeInput>) => step(s, { ...base, ...patch });

describe('trade now', () => {
  const ready = run(fresh(0), {}).state;
  const enter = run(ready, { now: 12 * M, price: 103, candles: [{ t: 11 * M, low: 100, high: 104, close: 103 }] }).state;

  it('waits until the three checks agree', () => {
    expect(run(fresh(0), { futures: -1 }).state.phase).toBe('WAIT');
    expect(run(fresh(0), { same: 1 }).state.phase).toBe('WAIT');
    expect(ready.phase).toBe('READY');
  });
  it('freezes the levels and enters only on a candle that comes to the level and closes back', () => {
    const moved = run(ready, { now: 11 * M, plan: { ...plan, entry: 102 } }).state;
    expect(moved.levels?.entry).toBe(100);
    expect(enter.phase).toBe('ENTER');
    expect(enter.call).toMatchObject({ entry: 103, stop: 90, t1: 130 });
  });
  it('cancels when price breaks the stop first', () => {
    expect(run(ready, { price: 89 }).state.phase).toBe('WAIT');
  });
  it('records the stop before the target', () => {
    const out = run(enter, { now: 14 * M, price: 120, candles: [{ t: 13 * M, low: 89, high: 131, close: 120 }] });
    expect(out.closed).toMatchObject({ why: 'STOP', exit: 90, r: -1 });
    expect(out.state.phase).toBe('EXIT');
  });
  it('exits when the signals stay against it for two candles', () => {
    const c = (t: number) => ({ t, low: 101, high: 104, close: 102 });
    const one = run(enter, { now: 14 * M, price: 102, lean: -1, futures: -1, candles: [c(13 * M)] }).state;
    expect(one.phase).toBe('HOLD');
    expect(run(one, { now: 15 * M, price: 102, lean: -1, futures: -1, candles: [c(14 * M)] }).closed?.why).toBe('SIGNALS');
  });
  it('splits the record at noon', () => {
    const t = tally([{ long: true, at: '10:00', entry: 1, stop: 0, t1: 3, why: 'TARGET', r: 2 }, { long: true, at: '13:00', entry: 1, stop: 0, t1: 3, why: 'STOP', r: -1 }]);
    expect(t.morning.sumR).toBe(2);
    expect(t.afternoon.stop).toBe(1);
  });
});
