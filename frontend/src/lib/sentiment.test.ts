import { describe, expect, it } from 'vitest';
import { notes, overall, read, summary, swing, today, type Factor } from './sentiment';

const f = (...d: (-1 | 0 | 1)[]): Factor[] => d.map((dir, i) => ({ label: `f${i}`, dir, text: '' }));

describe('sentiment', () => {
  it('counts facts equally and says so when there are too few', () => {
    expect(read(f(1, 1, 1, 0)).mood).toBe('Strongly bullish');
    expect(read(f(1, 1, 0, 0, -1)).mood).toBe('Neutral');
    expect(read(f(-1, -1, 0, 0)).mood).toBe('Bearish');
    expect(read(f(1, 1)).mood).toBe('Not enough data');
  });
  it('colours the plain Bullish and Bearish too, not only the strong ones', () => {
    expect(read(f(1, 1, 0, 0, -1, 0)).tone).toBe('flat');
    expect([read(f(1, 1, 1, -1, 0, 0)).mood, read(f(1, 1, 1, -1, 0, 0)).tone]).toEqual(['Bullish', 'up']);
    expect([read(f(-1, -1, -1, 1, 0, 0)).mood, read(f(-1, -1, -1, 1, 0, 0)).tone]).toEqual(['Bearish', 'dn']);
  });
  it('treats a flat figure as neither', () => {
    const r = today({ price: 100.05, prevClose: 100, open: 100, candles: [[101, 99, 100], [101, 99, 100], [101, 99, 100]], net: 0, call: 'WAIT', futuresDir: 0, futuresWord: 'unclear', zone: 'B/W' });
    expect([r.up, r.down, r.mood]).toEqual([0, 0, 'Neutral']);
  });
  it('reads a steady rise as bullish over days and words a disagreement', () => {
    const days = swing({ price: 160, closes: Array.from({ length: 60 }, (_, i) => 100 + i), view: { dir: 1, verdict: 'BUY (Stage 2)' } });
    expect(days.mood).toBe('Strongly bullish');
    const now = today({ price: 95, prevClose: 100, open: 99, candles: [[99, 98, 98], [98, 96, 96], [96, 95, 95]], net: -0.6, call: 'GO SHORT', futuresDir: -1, futuresWord: 'Short', zone: 'BST' });
    expect(summary(now, days)).toBe('The two disagree: today leans down, the recent weeks lean up.');
  });
});

describe('observations', () => {
  const past = Array.from({ length: 20 }, () => ({ high: 105, low: 95, close: 100 }));
  it('warns of a chase, a stretch and a missing confirmation, and names what would change it', () => {
    const n = notes({ now: read(f(1, 1, 1)), days: read(f(1, 1, 1)), price: 140, call: 'WAIT', past, todayHigh: 141, todayLow: 120, dayAverage: 130, support: 128, resistance: 141 });
    const text = n.map((x) => x.text).join(' | ');
    expect(text).toContain('do not confirm');
    expect(text).toContain('late to chase');
    expect(text).toContain('Stretched');
    expect(text).toContain('Just under resistance 141');
    expect(text).toContain('stronger above 141, weaker below 130');
  });
  it('says one line for a group', () => {
    expect(overall([{ name: 'A', now: read(f(1, 1, 1)) }, { name: 'B', now: read(f(-1, -1, -1)) }]).text).toBe('Mixed: up in A; down in B.');
    expect(overall([{ name: 'A', now: read(f(1, 1, 1)) }]).tone).toBe('up');
  });
});
