import { describe, expect, it } from 'vitest';
import { sides } from './sides';

describe('long and short confidence', () => {
  it('splits the voting weight between the two sides', () => {
    expect(sides([{ members: 1, cap: 1, strength: -1 }, { members: 2, cap: 1, strength: -0.5 }, { members: 1, cap: 2, strength: 0.5 }, { members: 0, cap: 0, strength: 0 }])).toEqual({ long: 25, short: 38, neither: 37 });
  });
  it('says nothing without a voting group', () => {
    expect(sides([])).toBeNull();
  });
});
