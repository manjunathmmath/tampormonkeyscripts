import { describe, expect, it } from 'vitest';
import { stance } from './stance';

const g = (strength: number) => ({ strength, cap: 1, members: 1 });
describe('stance', () => {
  it('names strong, plain, leaning and mixed', () => {
    expect(stance({ families: [g(-1), g(-1), g(-1), g(-1)], agree: 4, voting: 4 })?.label).toBe('STRONG BEARISH');
    expect(stance({ families: [g(0.7), g(0.7), g(0.7)], agree: 3, voting: 3 })?.label).toBe('BULLISH');
    expect(stance({ families: [g(0.4), g(0.4), g(0), g(0)], agree: 2, voting: 4 })?.label).toBe('LEANING BULLISH');
    expect(stance({ families: [g(0.5), g(-0.4)], agree: 1, voting: 2 })?.label).toBe('MIXED · NO CLEAR SIDE');
  });
  it('flags the dead zone and thin data', () => {
    expect(stance({ families: [g(-1), g(-1), g(-1)], agree: 3, voting: 3, deadZoneBand: { broken: null } })?.label).toBe('WEAK BEARISH · CHOPPY');
    expect(stance({ families: [g(1)], agree: 1, voting: 1 })?.label).toBe('NOT ENOUGH DATA');
    expect(stance(null)).toBeNull();
  });
});
