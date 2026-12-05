import { describe, expect, it } from 'vitest';
import { entryChecks, entryVerdict, oddsNumbers, planOver, readiness } from './entryCheck';

describe('one verdict', () => {
  const p = { long: true, entry: 156800, stop: 156200, t1: 159200, call: 'GO LONG', deadZone: false, guard: null };
  const turned = { open: 156760, high: 156900, low: 156740, close: 156850 };
  it('names the price to wait for when the current one is too high', () => {
    const v = entryVerdict({ ...p, price: 158435, candle: null });
    expect(v.title).toBe('DO NOT ENTER AT 1,58,435');
    expect(v.text).toContain('Wait for 1,56,950 or lower');
  });
  it('allows only when every check passes, and waits for the candle', () => {
    expect(entryVerdict({ ...p, price: 156850, candle: turned }).title).toContain('RULES ALLOW A LONG');
    expect(entryVerdict({ ...p, price: 156850, candle: null }).title).toBe('WAIT FOR THE TURN');
  });
  it('says no entry for a finished plan, a dead zone or a call that disagrees', () => {
    expect(entryVerdict({ ...p, price: 159300, candle: null }).text).toContain('past target 1');
    expect(entryVerdict({ ...p, price: 156850, candle: turned, deadZone: true }).title).toBe('NO ENTRY');
    expect(entryVerdict({ ...p, price: 156850, candle: turned, call: 'WAIT' }).text).toContain('do not support');
  });
});

describe('a finished plan', () => {
  it('says price is past the target or the stop', () => {
    const p = { long: true, stop: 122850, t1: 123350 };
    expect(planOver({ ...p, price: 124615 })).toContain('past target 1');
    expect(planOver({ ...p, price: 122800 })).toContain('past the stop');
    expect(planOver({ ...p, price: 123100 })).toBe('');
    expect(planOver({ long: false, price: 90, stop: 102, t1: 92 })).toContain('past target 1');
  });
});

const base = { long: true, entry: 156800, stop: 156200, t1: 159200, call: 'GO LONG', deadZone: false, guard: null };

describe('entry checks', () => {
  it('waits when price is far above the entry: poor gain for the risk', () => {
    const c = entryChecks({ ...base, price: 158435, candle: { open: 158500, high: 158520, low: 158400, close: 158435 } });
    expect(c.map((x) => x.ok)).toEqual([false, false, true, false, true]);
    expect(readiness(c).word).toBe('WAIT');
  });
  it('is ready when price is at the entry and the candle turned up', () => {
    const c = entryChecks({ ...base, price: 156850, candle: { open: 156760, high: 156900, low: 156740, close: 156850 } });
    expect(readiness(c)).toEqual({ passed: 5, word: 'READY' });
  });
  it('mirrors for a sell and blocks on the guard', () => {
    const c = entryChecks({ long: false, entry: 100, stop: 102, t1: 92, price: 100, call: 'GO SHORT', deadZone: false, guard: true, candle: { open: 100.5, high: 100.6, low: 99.8, close: 100 } });
    expect(c.map((x) => x.ok)).toEqual([true, true, true, true, false]);
  });
});

describe('odds numbers', () => {
  it('gives the win share beside the share needed after costs, and nothing on few cases', () => {
    expect(oddsNumbers({ n: 120, wins: 38, losses: 62, neither: 20, avgR: 0.2 }, 600, 2400, 36)).toEqual({ win: 38, need: 21, neither: 17, net: 0.14 });
    expect(oddsNumbers({ n: 12, wins: 6, losses: 6, neither: 0, avgR: 0 }, 1, 1, null)).toBeNull();
  });
});
