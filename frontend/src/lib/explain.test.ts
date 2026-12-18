import { describe, expect, it } from 'vitest';
import { explain } from './explain';

describe('explain', () => {
  it('says where price is against the plan and lists the checks', () => {
    const parts = explain({
      label: 'NIFTY 50', stance: { label: 'STRONG BEARISH', tone: 'dn', hint: 'x' }, families: [{ name: 'Futures', dir: -1 }, { name: 'OI', dir: 0 }], score: -5,
      price: 25883, plan: { long: false, entryPx: 25890, stop: 25948, t1: 25807, t2: null }, deadZone: false,
      answer: { title: 'WAIT FOR THE TURN', text: 't', checks: [{ ok: true, label: 'Price in the entry zone', text: 'At 25,883.' }, { ok: false, label: 'Candle turned back', text: 'no' }] },
    });
    const all = parts.flatMap((p) => p.lines).join('\n');
    expect(all).toContain('at the entry now');
    expect(all).toContain('strongly bearish');
    expect(all).toContain('✗ Candle turned back');
    expect(all).toContain('Pointing down: Futures');
  });
  it('handles no plan', () => {
    expect(explain({ label: 'A', stance: null, families: [], score: null, price: 1, plan: null, answer: null, deadZone: false }).flatMap((p) => p.lines).some((l) => l.includes('no trade plan'))).toBe(true);
  });
});
