/**
 * The "Bounce?" column, ported from the old app's bounceOdds.js (`_psBoQuickOne`): among past days on the same side of the
 * 200-day average with a similar 20-day move, how often price reversed by 1 ATR before moving 1 ATR further, within 5 sessions.
 */
import type { DCandle } from './positional.js';

export interface Bounce { kind: 'bounce' | 'pullback'; pct: number | null; n: number; allPct: number | null; allN: number }

const H = 5;
const FRAC = 0.8;
const MIN_BARS = 260;
export const BOUNCE_MIN_CASES = 8;

export function bounceOdds(candles: DCandle[]): Bounce | null {
  const n = candles.length;
  if (n < MIN_BARS) return null;
  const c = candles.map((x) => Number(x[4]));
  const h = candles.map((x) => Number(x[2]));
  const l = candles.map((x) => Number(x[3]));
  const atr = new Array<number>(n).fill(0);
  const tr = new Array<number>(n).fill(0);
  let sum = 0;
  for (let i = 1; i < n; i++) {
    tr[i] = Math.max(h[i]! - l[i]!, Math.abs(h[i]! - c[i - 1]!), Math.abs(l[i]! - c[i - 1]!));
    sum += tr[i]!;
    if (i > 14) sum -= tr[i - 14]!;
    if (i >= 14) atr[i] = sum / 14;
  }
  let s200 = 0;
  const sma = c.map((v, i) => {
    s200 += v;
    if (i >= 200) s200 -= c[i - 200]!;
    return i >= 199 ? s200 / 200 : null;
  });
  const state = (t: number): { down: boolean; z: number } | null =>
    t < 200 || sma[t] == null || !(atr[t]! > 0) ? null : { down: c[t]! < sma[t]!, z: (c[t]! - c[t - 20]!) / atr[t]! };
  const now = state(n - 1);
  if (!now) return null;
  const stretched = now.down ? now.z <= -2 : now.z >= 2;
  const similar = (z: number): boolean => (!stretched ? Math.abs(z - now.z) <= 1 : now.down ? z <= FRAC * now.z : z >= FRAC * now.z);
  let rev = 0;
  let cases = 0;
  let allRev = 0;
  let all = 0;
  let lastAll = -1e9;
  let lastCase = -1e9;
  for (let t = 200; t + H < n; t++) {
    const s = state(t);
    if (!s || s.down !== now.down) continue;
    // one case per window so windows do not overlap
    const isAll = t - lastAll >= H;
    const isCase = similar(s.z) && t - lastCase >= H;
    if (!isAll && !isCase) continue;
    let reversed = false;
    for (let j = t + 1; j <= t + H; j++) {
      const up = h[j]! >= c[t]! + atr[t]!;
      const dn = l[j]! <= c[t]! - atr[t]!;
      // a day touching both levels counts against the reversal
      if (up || dn) { reversed = now.down ? up && !dn : dn && !up; break; }
    }
    if (isAll) { all++; lastAll = t; if (reversed) allRev++; }
    if (isCase) { cases++; lastCase = t; if (reversed) rev++; }
  }
  return {
    kind: now.down ? 'bounce' : 'pullback',
    pct: cases >= BOUNCE_MIN_CASES ? Math.round((rev / cases) * 100) : null,
    n: cases,
    allPct: all ? Math.round((allRev / all) * 100) : null,
    allN: all,
  };
}
