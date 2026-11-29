import { describe, expect, it } from 'vitest';
import { riskBudget } from '../src/settings/budget.js';

const s = (v: Record<string, number>) => ({ num: (k: string) => v[k] ?? null });

describe('risk budget', () => {
  it('uses the fixed loss limit when given, else capital x risk %', () => {
    expect(riskBudget(s({ max_loss_per_trade: 100000, margin: 500000, risk_pct_per_trade: 1 }))).toBe(100000);
    expect(riskBudget(s({ max_loss_per_trade: 0, margin: 500000, risk_pct_per_trade: 1 }))).toBe(5000);
    expect(riskBudget(s({}))).toBe(0);
  });
});
