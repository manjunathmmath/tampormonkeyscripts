import { describe, expect, it } from 'vitest';
import { profileOf, vwapOf } from './profile';

const c = (low: number, high: number, vol: number) => ['t', low, high, low, (low + high) / 2, vol];

describe('profile', () => {
  const day = [c(100, 101, 10), c(100, 101, 500), c(105, 106, 10), c(108, 109, 10), c(109, 110, 10)];
  it('puts the point of control where the volume traded', () => {
    const p = profileOf(day)!;
    expect(p.poc).toBeLessThan(101.1);
    expect(p.val).toBeLessThanOrEqual(p.poc);
    expect(p.byTime).toBe(false);
  });
  it('counts time when there is no volume', () => {
    expect(profileOf(day.map((k) => [...k.slice(0, 5), 0]))!.byTime).toBe(true);
  });
  it('averages price by volume', () => {
    expect(vwapOf(day).at(-1)!).toBeLessThan(102);
  });
});
