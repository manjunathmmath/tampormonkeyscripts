import { describe, expect, it } from 'vitest';
import { nearestZones } from './desk';

describe('decision desk', () => {
  it('picks the zones either side', () => {
    const z = nearestZones([{ price: 90, strength: 3 }, { price: 99, strength: 1 }, { price: 110, strength: 2 }, { price: 120, strength: 5 }], 100);
    expect(z.above!.price).toBe(110);
    expect(z.below!.price).toBe(90);
  });
});
