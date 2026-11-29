import { describe, expect, it } from 'vitest';
import { futWords, readingAt, runs, scoreWord } from './strips';

const p = [{ t: '09:20', v: 'SHORT' }, { t: '09:25', v: 'LONG' }, { t: '09:30', v: 'LONG' }];

describe('strip readings', () => {
  it('reads the time asked for and how long it has read that way', () => {
    expect(readingAt(p, null, (a, b) => a.v === b.v)).toEqual({ point: p[2], since: '09:25' });
    expect(readingAt(p, '09:22', (a, b) => a.v === b.v)).toEqual({ point: p[0], since: '09:20' });
    expect(readingAt(p, '09:00', (a, b) => a.v === b.v)).toBeNull();
  });
  it('groups runs and names things plainly', () => {
    expect(runs(p, (x) => x.v)).toEqual([{ from: 0, to: 0, key: 'SHORT' }, { from: 1, to: 2, key: 'LONG' }]);
    expect(futWords('SHOT_COVERING')).toBe('Short covering');
    expect([scoreWord(5), scoreWord(1), scoreWord(0), scoreWord(-4)]).toEqual(['strongly bullish', 'bullish', 'neutral', 'strongly bearish']);
  });
});
