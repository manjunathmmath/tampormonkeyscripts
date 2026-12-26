import { describe, expect, it } from 'vitest';
import { bounceOdds } from '../src/engine/bounce.js';
import type { DCandle } from '../src/engine/positional.js';

const series = (close: (i: number) => number, n = 500): DCandle[] => Array.from({ length: n }, (_, i) => [`d${i}`, close(i), close(i) + 1, close(i) - 1, close(i), 1] as unknown as DCandle);

describe('bounce odds', () => {
  it('needs enough history', () => {
    expect(bounceOdds(series(() => 100, 100))).toBeNull();
  });
  it('reads a steady rise as a pullback question with no pullbacks', () => {
    const b = bounceOdds(series((i) => 100 + i * 3))!;
    expect(b.kind).toBe('pullback');
    expect(b.pct).toBe(0);
    expect(b.n).toBeGreaterThanOrEqual(8);
  });
  it('reads a steady fall as a bounce question', () => {
    expect(bounceOdds(series((i) => 3000 - i * 3))!.kind).toBe('bounce');
  });
});
