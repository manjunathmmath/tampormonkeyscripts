import { describe, expect, it } from 'vitest';
import { strikeStory } from './strikeStory';
import type { OiStrikeView } from '../api';

const row = (strike: string, o: Partial<OiStrikeView> = {}): OiStrikeView => ({ strike, atm: false, oiCE: '10', oiPE: '10', chgCE: '2', chgPE: '2', obvCE: -5, obvPE: -5, ivCE: 12, ivPE: 13, ceLabel: 'CE WRITE', peLabel: 'PE WRITE', score: 0, ...o });

describe('strike story', () => {
  const atm = row('100', { atm: true });
  it('calls opposing sides that cancel out mixed', () => {
    const r = row('110', { score: 0.2 });
    const s = strikeStory(r, [atm, r]);
    expect(s.lean).toBe('Mixed');
    expect(s.summary).toContain('cancel out');
    expect(s.notes.join(' ')).toContain('do not read them as support');
    expect(s.sides[1]!.weak.join(' ')).toContain('in the money');
  });
  it('follows the server score and says which side counted', () => {
    const r = row('110', { score: -1 });
    const s = strikeStory(r, [atm, r]);
    expect(s.lean).toBe('Bearish');
    expect(s.summary).toContain('the call side counts for more');
  });
  it('says nothing is clear when neither side is labelled', () => {
    const r = row('90', { ceLabel: 'CE NEUTRAL', peLabel: 'PE NEUTRAL' });
    expect(strikeStory(r, [atm, r]).lean).toBe('No clear read');
  });
});
