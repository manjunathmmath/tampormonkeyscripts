import { describe, expect, it } from 'vitest';
import { movieStory, type MovieData } from './movieStory';

const times = Array.from({ length: 8 }, (_, i) => `10:${String(i * 5).padStart(2, '0')}`);
const m: MovieData = {
  times, spot: times.map(() => 105), strikes: [100, 110], unit: 'lakh',
  ce: [times.map(() => 5), times.map((_, i) => 10 + i)],
  pe: [times.map((_, i) => 20 - i), times.map(() => 3)],
  prevCe: [5, 8], prevPe: [25, 3],
};

describe('movie story', () => {
  it('reads the wall side only, and whether it is building or coming off', () => {
    const up = movieStory(m, 1, 7);
    expect(up.summary).toContain('possible resistance, strengthening');
    expect(up.sides[0]).toMatchObject({ counts: true, today: 9, recent: 6 });
    expect(up.sides[1]!.text).toContain('not a wall');
    const dn = movieStory(m, 0, 7);
    expect(dn.summary).toContain('possible support, weakening');
    expect(dn.sides[1]!.text).toContain('weaker than yesterday');
  });
});
