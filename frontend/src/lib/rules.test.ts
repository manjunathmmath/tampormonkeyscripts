import { describe, expect, it } from 'vitest';
import { evaluate, minutesToClose, type RuleIn } from './rules';

const ok = (n: number) => Array.from({ length: 5 }, (_, i) => ({ ok: i < n, label: `c${i}`, text: `t${i}` }));
const base: RuleIn = { name: 'NIFTY 50', call: 'GO LONG', expiryToday: false, minToClose: 120, plan: { long: true }, checks: ok(5), deadZone: false, redGates: 0, other: { name: 'BANK NIFTY', call: 'GO LONG' }, eventInMin: null, stage: 2 };

describe('trading rules', () => {
  it('allows when every rule passes', () => expect(evaluate(base).verdict.title).toBe('RULES ALLOW LONG'));
  it('blocks an expiry day', () => expect(evaluate({ ...base, expiryToday: true }).verdict).toMatchObject({ tone: 'no', title: 'NO TRADE' }));
  it('blocks a WAIT call', () => expect(evaluate({ ...base, call: 'WAIT — Dead Zone' }).verdict.tone).toBe('no'));
  it('waits while the entry check is not all green', () => expect(evaluate({ ...base, checks: ok(2) }).verdict).toMatchObject({ tone: 'wait', title: 'WAIT' }));
  it('blocks the wrong stage', () => expect(evaluate({ ...base, stage: 4 }).verdict.tone).toBe('no'));
  it('blocks a plan against the call', () => expect(evaluate({ ...base, plan: { long: false } }).verdict.tone).toBe('no'));
  it('does not allow when the other index disagrees', () => expect(evaluate({ ...base, other: { name: 'BANK NIFTY', call: 'GO SHORT' } }).verdict.tone).toBe('wait'));
  it('warns near the close', () => expect(evaluate({ ...base, minToClose: 20 }).rules.find((r) => r.id === 'overnight')!.status).toBe('warn'));
  it('counts minutes to the close only in hours', () => {
    expect(minutesToClose(Date.UTC(2026, 11, 8, 9, 0))).toBe(15 * 60 + 30 - (9 * 60 + 0 + 330));
    expect(minutesToClose(Date.UTC(2026, 11, 8, 11, 0))).toBeNull();
    expect(minutesToClose(Date.UTC(2026, 11, 6, 6, 0))).toBeNull();
  });
  it('blocks when the day loss limit is reached', () => {
    const r = evaluate({ ...base, day: { pnl: -5000, trades: 2, maxLoss: 5000, maxTrades: 0 } });
    expect(r.rules.find((x) => x.id === 'limits')!.status).toBe('fail');
    expect(r.verdict.tone).toBe('no');
  });
  it('passes inside the limits and is n/a when none are set', () => {
    expect(evaluate({ ...base, day: { pnl: -100, trades: 1, maxLoss: 5000, maxTrades: 3 } }).rules.find((x) => x.id === 'limits')!.status).toBe('pass');
    expect(evaluate({ ...base, day: { pnl: 0, trades: 0, maxLoss: 0, maxTrades: 0 } }).rules.find((x) => x.id === 'limits')!.status).toBe('na');
  });
});
