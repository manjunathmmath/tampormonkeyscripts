import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DailyViewService } from '../src/marketdata/dailyView.js';

describe('daily-chart view', () => {
  it('reads a name once for the previous close and keeps it', async () => {
    let reads = 0;
    const s = new DailyViewService({
      dataDir: mkdtempSync(join(tmpdir(), 'dv-')),
      previousDay: () => '2026-11-26',
      positional: async (_day, names, onEach) => { reads++; names.forEach((n) => onEach(n, { verdict: 'SELL', convictionPct: 60, since: null })); },
    });
    const a = await s.view('2026-11-27', 'AAA');
    const b = await s.view('2026-11-27', 'AAA');
    expect(a).toMatchObject({ asOf: '2026-11-26', trend: { dir: -1, conviction: 60 } });
    expect(b).toEqual(a);
    expect(reads).toBe(1);
  });
});
