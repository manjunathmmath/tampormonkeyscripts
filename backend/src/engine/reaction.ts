/**
 * "Where might a move stop, and how likely is it to get there?" counted from the instrument's own past 5-minute candles. Two plain frequencies, no forecast:
 *  - reach: on past days, from this same time of day, how often did price travel at least this far (measured in average candle ranges) in that direction before the close;
 *  - hold: how often a past first touch of a previous-day high, low or close turned back by 3 candle ranges before it broke 3 candle ranges through.
 * OI walls and max pain are counted only from the days the recorder has saved. The 9:15 levels have no history, so a zone made only of those has a reach figure but no hold figure.
 */
import type { Candle } from '../kite/client.js';
import { rangeAt } from './entryOdds.js';

export type PrevKind = 'Prev-day high' | 'Prev-day low' | 'Prev-day close';
export type LevelKind = PrevKind | 'OI wall' | 'Max pain';
export const KINDS: PrevKind[] = ['Prev-day high', 'Prev-day low', 'Prev-day close'];
export interface Rate { n: number; hit: number }
/** reversal distance and break distance, in average candle ranges at the touch */
export const HOLD_MULT = 3;
export const MIN_CASES = 8;

/** from candle index `i` of each past day: share of days price went `distAtr` ranges up (or down) from that candle's close before the day's end */
export function reachRate(days: Candle[][], i: number, distAtr: number, up: boolean): Rate {
  let n = 0;
  let hit = 0;
  for (const day of days) {
    if (day.length <= i + 1) continue;
    const atr = rangeAt(day, i);
    if (!(atr > 0)) continue;
    const base = day[i]![4];
    const target = base + (up ? 1 : -1) * distAtr * atr;
    n++;
    for (let j = i + 1; j < day.length; j++) {
      if (up ? day[j]![2] >= target : day[j]![3] <= target) { hit++; break; }
    }
  }
  return { n, hit };
}

export interface HoldRates { res: Rate; sup: Rate }

/** what happened after candle `j` touched level L: turned back, broken through, or neither by the close (not counted) */
function score(day: Candle[], j: number, L: number, fromBelow: boolean, slot: Rate): void {
  const R = HOLD_MULT * rangeAt(day, j);
  if (!(R > 0)) return;
  for (let m = j + 1; m < day.length; m++) {
    const c = day[m]!;
    const turned = fromBelow ? c[3] <= L - R : c[2] >= L + R;
    const broke = fromBelow ? c[2] >= L + R : c[3] <= L - R;
    if (broke) { slot.n++; return; }
    if (turned) { slot.n++; slot.hit++; return; }
  }
}

/** the levels as the recorder saw them at one 5-minute slot */
export interface Mark { t: string; res?: number; sup?: number; pain?: number }

/**
 * The same count for the call wall, put wall and max pain. These move during the day and have no past record except what the recorder saved, so each candle
 * is tested against the value saved at or before its start (nothing from later). Only the first touch of the day on each side is counted.
 */
export function recordedHoldRates(days: { candles: Candle[]; marks: Mark[] }[]): Record<'OI wall' | 'Max pain', HoldRates> {
  const empty = (): HoldRates => ({ res: { n: 0, hit: 0 }, sup: { n: 0, hit: 0 } });
  const out = { 'OI wall': empty(), 'Max pain': empty() };
  for (const { candles: day, marks } of days) {
    const sorted = [...marks].sort((a, b) => a.t.localeCompare(b.t));
    const done = new Set<string>();
    for (let j = 1; j < day.length - 1; j++) {
      const at = String(day[j]![0]).slice(11, 16);
      const mk = sorted.filter((x) => x.t <= at).pop();
      if (!mk) continue;
      const prev = day[j - 1]![4];
      const tests: [string, 'OI wall' | 'Max pain', number | undefined, boolean][] = [
        ['wr', 'OI wall', mk.res, true], ['ws', 'OI wall', mk.sup, false], ['pr', 'Max pain', mk.pain, true], ['ps', 'Max pain', mk.pain, false],
      ];
      for (const [key, kind, L, fromBelow] of tests) {
        if (done.has(key) || L == null || !(day[j]![3] <= L && L <= day[j]![2]) || (fromBelow ? !(prev < L) : !(prev > L))) continue;
        done.add(key);
        score(day, j, L, fromBelow, fromBelow ? out[kind].res : out[kind].sup);
      }
    }
  }
  return out;
}

/** the first touch of the previous day's high, low and close on each day: turned back (hit) or broken through (not a hit); a touch that did neither by the close is left out. A candle that does both counts as broken. */
export function holdRates(days: Candle[][]): Record<PrevKind, HoldRates> {
  const out = Object.fromEntries(KINDS.map((k) => [k, { res: { n: 0, hit: 0 }, sup: { n: 0, hit: 0 } }])) as Record<PrevKind, HoldRates>;
  for (let d = 1; d < days.length; d++) {
    const prev = days[d - 1]!;
    const day = days[d]!;
    if (!prev.length || day.length < 4) continue;
    const levels: Record<PrevKind, number> = { 'Prev-day high': Math.max(...prev.map((c) => c[2])), 'Prev-day low': Math.min(...prev.map((c) => c[3])), 'Prev-day close': prev[prev.length - 1]![4] };
    for (const kind of KINDS) {
      const L = levels[kind];
      for (let j = 1; j < day.length - 1; j++) {
        const k = day[j]!;
        if (!(k[3] <= L && L <= k[2])) continue;
        const fromBelow = day[j - 1]![4] < L;
        score(day, j, L, fromBelow, fromBelow ? out[kind].res : out[kind].sup);
        break; // only the first touch of the day
      }
    }
  }
  return out;
}

export const pct = (r: Rate): number | null => (r.n >= MIN_CASES ? Math.round((r.hit / r.n) * 100) : null);

export interface Retrace { pct: 38 | 50 | 62; price: number }
export interface RetraceLeg { up: boolean; from: number; to: number; levels: Retrace[] }

/**
 * The pullback levels of today's move: 38.2, 50 and 61.8 percent of the leg between the day's low and high, measured back from the latest extreme.
 * The leg is the low-to-high move when the high came last, the high-to-low move when the low came last. It must be at least `minRanges` average candle ranges
 * long, and only levels still ahead of the price (not yet passed) are returned.
 */
export function retraceLeg(today: Candle[], spot: number, atr: number, minRanges = 3): RetraceLeg | null {
  if (today.length < 6 || !(atr > 0)) return null;
  let hi = 0;
  let lo = 0;
  today.forEach((c, k) => {
    if (c[2] >= today[hi]![2]) hi = k;
    if (c[3] <= today[lo]![3]) lo = k;
  });
  const top = today[hi]![2];
  const bottom = today[lo]![3];
  const size = top - bottom;
  if (!(size >= minRanges * atr)) return null;
  const up = lo < hi;
  const levels = ([[38, 0.382], [50, 0.5], [62, 0.618]] as const)
    .map(([p, f]) => ({ pct: p as 38 | 50 | 62, price: up ? top - f * size : bottom + f * size }))
    .filter((l) => (up ? l.price < spot : l.price > spot));
  return levels.length ? { up, from: up ? bottom : top, to: up ? top : bottom, levels } : null;
}
