import { describe, expect, it } from 'vitest';
import { scoreDay, tally, type Bar, type SeenPlan } from '../src/engine/scorecard.js';

const plan = (o: Partial<SeenPlan> = {}): SeenPlan => ({ t: '10:00', long: true, forced: false, rank: 2, entry: 100, stop: 90, t1: 120, atLevel: false, since: 1, ...o });
const bar = (t: string, h: number, l: number, c = (h + l) / 2): Bar => ({ t, h, l, c });
const run = (bars: Bar[], seen = [plan()]) => scoreDay('2026-01-05', 'NIFTY 50', seen, bars, true);

describe('scorecard', () => {
  it('counts a target after entry, ignoring candles from before the plan was saved', () => {
    const [t] = run([bar('09:55', 130, 80), bar('10:00', 104, 99), bar('10:05', 121, 105)]);
    expect([t!.outcome, t!.r]).toEqual(['target', 2]);
  });
  it('gives the stop when one candle touches both', () => {
    expect(run([bar('10:00', 104, 99), bar('10:05', 125, 85)])[0]!.outcome).toBe('stopped');
  });
  it('a plan replaced before price reached it is not entered later, and is counted once while unchanged', () => {
    const out = run([bar('10:00', 110, 105), bar('10:10', 104, 99)], [plan(), plan({ t: '10:05' }), plan({ t: '10:10', long: false, entry: 104, stop: 114, t1: 90, since: 2 })]);
    expect(out.map((t) => t.outcome)).toEqual(['not reached', 'open']);
    expect(tally(out)).toMatchObject({ plans: 2, entered: 1 });
  });
});
