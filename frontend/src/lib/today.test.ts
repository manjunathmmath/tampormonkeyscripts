import { describe, expect, it } from 'vitest';
import { countPlans, type PlanRecord } from './today';

const p = (outcome: PlanRecord['outcome']): PlanRecord => ({ t: '10:00', long: true, entry: 1, stop: 0, t1: 2, outcome, ended: null });

describe('today\'s plans', () => {
  it('counts how they ended, keeping the never-entered apart', () => {
    expect(countPlans([p('TARGET'), p('STOP'), p('STOP'), p('MISSED')])).toBe('4 plans · 1 target · 2 stops · 1 never entered');
    expect(countPlans([])).toBe('no plan yet');
  });
});
