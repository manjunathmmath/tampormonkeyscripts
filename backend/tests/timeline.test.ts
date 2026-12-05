import { describe, expect, it } from 'vitest';
import { futuresEvents, mergeEvents, planEvents, planStory, priceEvents, signalEvents, stepTimes, type Step } from '../src/engine/timeline.js';
import { ordersOf } from '../src/marketdata/timeline.js';
import type { Candle } from '../src/kite/client.js';

const k = (t: string, o: number, h: number, l: number, c: number, v = 100): Candle => [`2026-12-03T${t}:00+0530`, o, h, l, c, v];
const step = (t: string, call: string, extra: Partial<Step> = {}): Step => ({ t, price: 100, call, net: 0.5, agree: 3, voting: 4, deadZone: false, plan: null, remark: null, passed: null, ...extra });

describe('timeline events', () => {
  it('reads the open, the opening range break and the first close beyond a level', () => {
    const c = [k('09:15', 101, 102, 100, 101), k('09:20', 101, 102, 100, 101), k('09:25', 101, 102, 100, 101), k('09:30', 101, 106, 101, 105)];
    const e = priceEvents(c, 100, { aso: 104, ast: 110, bso: 96, bst: 90 }, 'B/W').map((x) => `${x.t} ${x.title}`);
    expect(e[0]).toContain('09:15 Opened 101');
    expect(e).toContain('09:35 Broke above the opening range 102');
    expect(e).toContain('09:35 Closed above ASO 104');
    expect(e.some((x) => x.includes('AST'))).toBe(false);
  });
  it('lists call changes once and folds a flicker', () => {
    const e = signalEvents([step('09:20', 'WAIT'), step('09:25', 'GO LONG'), step('09:30', 'GO LONG'), step('09:35', 'WAIT'), step('09:40', 'GO LONG')]);
    expect(e.map((x) => x.title)).toEqual(['First call: WAIT', 'Call changed: WAIT → GO LONG', 'Call flickered to WAIT and back']);
  });
  it('follows a held plan to its entry and target', () => {
    const plan = { long: true, entry: 100, stop: 96, t1: 110 };
    const e = planEvents(
      [step('09:20', 'GO LONG', { plan }), step('09:30', 'GO LONG', { plan: { ...plan, entry: 101 }, passed: 5 }), step('09:40', 'GO LONG', { plan })],
      [k('09:20', 103, 104, 99, 102), k('09:30', 102, 111, 101, 110)],
    ).map((x) => x.title);
    expect(e[0]).toContain('Plan: LONG · entry 100');
    expect(e).toContain('Entry zone reached 100');
    expect(e).toContain('Entry check READY (5 of 5)');
    expect(e).toContain('Target 1 reached 110');
  });
  it('records how each plan ended, and a plan never entered is not a trade', () => {
    const plan = { long: true, entry: 100, stop: 96, t1: 110 };
    const steps = (n: number) => Array.from({ length: n }, (_, i) => step(`09:${20 + i * 10}`, 'GO LONG', { plan }));
    const stopped = planStory(steps(3), [k('09:20', 101, 102, 99, 100), k('09:30', 100, 101, 95, 96)]).plans;
    expect(stopped[0]).toMatchObject({ outcome: 'STOP', ended: '09:35' });
    const away = planStory(steps(3), [k('09:20', 104, 111, 103, 110)]).plans;
    expect(away[0]!.outcome).toBe('MISSED');
    // the entry candle also reaching the target does not count as a win
    expect(planStory(steps(2), [k('09:20', 104, 111, 99, 105)]).plans[0]!.outcome).toBe('OPEN');
  });
  it('needs a futures reading to last, and sorts newest first', () => {
    const f = futuresEvents([step('09:20', '', { remark: 'LONG' }), step('09:25', '', { remark: 'SHORT' }), step('09:30', '', { remark: 'SHORT' })]);
    expect(f.map((x) => x.title)).toEqual(['Futures: Short build-up']);
    expect(mergeEvents(f, [{ t: '10:00', group: 'price', tone: 'flat', title: 'x' }])[0]!.t).toBe('10:00');
    expect(stepTimes('09:20', '09:30')).toEqual(['09:20', '09:25', '09:30']);
  });
  it('takes only finished orders on that name', () => {
    const o = (tradingsymbol: string, status = 'COMPLETE') => ({ tradingsymbol, status, order_timestamp: '2026-12-03 10:05:00', transaction_type: 'BUY', filled_quantity: 5, average_price: 12 });
    expect(ordersOf('GOLDM', '2026-12-03', [o('GOLDM26DECFUT'), o('GOLD26DECFUT'), o('GOLDM26DECFUT', 'REJECTED')])).toHaveLength(1);
    expect(ordersOf('NIFTY BANK', '2026-12-03', [o('BANKNIFTY26DEC64000CE')])[0]).toMatchObject({ time: '10:05', qty: 5 });
  });
});
