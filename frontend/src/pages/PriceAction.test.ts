import { describe, expect, it } from 'vitest';
import { ladder, nearest, standing } from './PriceAction';

const lv = { open: 100, aso: 105, ast: 110, bso: 95, bst: 90, vixu: 115, vixl: 85 };

describe('price tiles', () => {
  it('lists levels and price from the top down', () => {
    expect(ladder({ name: 'NIFTY 50', ltp: 107, bars: [], lv }).map((r) => r.label)).toEqual(['VIXU', 'AST', 'LTP', 'ASO', 'OPEN', 'BSO', 'BST', 'VIXL']);
  });
  it('adds the 9:15 close for the pre-market future only', () => {
    expect(ladder({ name: 'GIFT NIFTY', ltp: 101, bars: [{ c: 102 }], lv }).some((r) => r.label === '9:15')).toBe(true);
  });
  it('finds the levels either side of the price', () => {
    const n = nearest(ladder({ name: 'NIFTY 50', ltp: 107, bars: [], lv }), 107);
    expect(n.above!.label).toBe('AST');
    expect(n.below!.label).toBe('ASO');
  });
  it('says where price stands', () => {
    expect(standing(107, lv).text).toBe('Above ASO');
    expect(standing(100, lv).text).toBe('Between BSO and ASO');
    expect(standing(84, lv).t).toBe('dn');
  });
});
