import { describe, expect, it } from 'vitest';
import { thinLabels } from './chartLabels';

const l = (y: number, title: string) => ({ y, title, color: '#000' });

describe('thinLabels', () => {
  it('shares one label between lines at nearly the same height, named after the most important', () => {
    const out = thinLabels([l(100, 'Prev close · 75% reach'), l(104, 'EXIT 25,948'), l(108, 'BSO 88%')], 100, false, false);
    expect(out.map((i) => i.title)).toEqual(['EXIT 25,948 +2']);
    expect(out[0]!.all).toEqual(['EXIT 25,948', 'Prev close · 75% reach', 'BSO 88%']);
  });
  it('keeps every plan label even when they touch', () => {
    expect(thinLabels([l(100, 'ENTRY 1'), l(102, 'TARGET 2')], 100, true, true)).toHaveLength(2);
  });
  it('shows fewer and shorter labels on a narrow chart', () => {
    const many = Array.from({ length: 12 }, (_, i) => l(i * 30, `L${i} · 40% reach`));
    const out = thinLabels(many, 0, true, false);
    expect(out).toHaveLength(7);
    expect(out[0]!.title).toBe('L0');
  });
});
