import { describe, expect, it } from 'vitest';
import { planOdds } from './planOdds';

const c = (wins: number, losses: number, avgR: number) => ({ n: 100, wins, losses, neither: 100 - wins - losses, avgR });
describe('planOdds', () => {
  it('gives each line its share of past cases', () => {
    expect(planOdds({ days: 40, costPoints: 0, plan: { t1: c(40, 45, 0.3), t2: c(20, 50, 0.1) } }, 50)).toEqual({ entry: 'GOOD', stop: 45, t1: 40, t2: 20, n: 100 });
    expect(planOdds({ days: 40, costPoints: 0, plan: { t1: c(30, 60, -0.2), t2: null } }, 50)?.entry).toBe('WEAK');
  });
  it('calls a rarely reached target a long shot even when the average is positive', () => {
    expect(planOdds({ days: 40, costPoints: 0, plan: { t1: c(10, 77, 0.3), t2: null } }, 50)?.entry).toBe('LONG SHOT');
  });
  it('says nothing on too little history', () => {
    expect(planOdds({ days: 5, costPoints: 0, plan: { t1: c(40, 45, 0.3), t2: null } }, 50)).toBeNull();
    expect(planOdds(null, 50)).toBeNull();
  });
});
