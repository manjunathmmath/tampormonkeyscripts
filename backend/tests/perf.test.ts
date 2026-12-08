import { describe, expect, it } from 'vitest';
import { RequestStats } from '../src/system/perf.js';

describe('request stats', () => {
  it('ranks routes by the time they cost and forgets old requests', () => {
    let t = 0;
    const s = new RequestStats(10 * 60_000, () => t);
    s.record('/boards', 4000);
    s.record('/boards', 2000);
    for (let i = 0; i < 20; i++) s.record('/health/ping', 5);
    const r = s.snapshot();
    expect(r.routes[0]).toMatchObject({ route: '/boards', calls: 2, avgMs: 3000, maxMs: 4000, totalSeconds: 6 });
    expect(r.total).toBe(22);
    t = 11 * 60_000;
    expect(s.snapshot().total).toBe(0);
  });
});
