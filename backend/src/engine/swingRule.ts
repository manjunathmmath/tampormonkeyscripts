/**
 * The positional screener's rating, built only from daily prices so that it can be tested on the same prices: an uptrend or downtrend by the Trend
 * Template, "now" when the price is near its 50-day average and "wait" when it has run away from it. The same rule is replayed on past days, so every
 * rating carries its own record. Past frequencies, never a forecast.
 */
import { ATR_STOP_MULT, ATR_TARGET_MULT, MILD_EXT_PCT, primaryRead, type DCandle } from './positional.js';
import { SIGNAL_LOOKBACK, TIMING_EARLY_ATR, TIMING_LATE_ATR, viewSign } from './positionalTiming.js';

/** sessions a past trade is given to reach its target or stop */
export const HOLD = 20;
/** fewer past trades than this say nothing about one stock */
export const MIN_TRADES = 8;

export type Call = 'BUY' | 'WAIT_BUY' | 'SELL' | 'WAIT_SELL' | 'NONE';
/** n past trades; how many reached the target first / the stop first; the summed result in units of the risk */
export interface Tally { n: number; target: number; stop: number; sumR: number }
export interface Rule {
  call: Call;
  entry: number | null;
  stop: number | null;
  target: number | null;
  /** % the price stands above (+) or below (−) its 50-day average */
  from50: number | null;
  /** this side's past trades of the rule, and of entering on any day (the yardstick) */
  rule: Tally;
  any: Tally;
  /** the rule's past trades by how far the view had already run on the day of entry */
  timing: Timing;
}
export type Phase = 'EARLY' | 'MID' | 'LATE' | 'NOT';
export type Timing = Record<Phase, Tally>;

const blank = (): Tally => ({ n: 0, target: 0, stop: 0, sumR: 0 });
const blankTiming = (): Timing => ({ EARLY: blank(), MID: blank(), LATE: blank(), NOT: blank() });
const count = (T: Tally, hit: 'target' | 'stop' | null, r: number): void => {
  T.n++;
  if (hit) T[hit]++;
  T.sumR += r;
};

export function swingRule(candles: readonly DCandle[], niftyCloses: readonly number[] | null): Rule | null {
  const n = candles.length;
  if (n < 210) return null;
  const c = candles.map((k) => k[4]);
  const sums = [0];
  for (const v of c) sums.push(sums[sums.length - 1]! + v);
  const sma = (i: number, w: number): number => (sums[i + 1]! - sums[i + 1 - w]!) / w;
  const atr: number[] = c.map(() => 0);
  let tr14 = 0;
  const trs: number[] = c.map(() => 0);
  for (let i = 1; i < n; i++) {
    const h = candles[i]![2];
    const l = candles[i]![3];
    trs[i] = Math.max(h - l, Math.abs(h - c[i - 1]!), Math.abs(l - c[i - 1]!));
    tr14 += trs[i]!;
    if (i > 14) tr14 -= trs[i - 14]!;
    if (i >= 14) atr[i] = tr14 / 14;
  }
  // the index closes are lined up from the newest day backwards
  const shift = niftyCloses ? niftyCloses.length - n : 0;

  /** +1 uptrend by the template on day i, −1 downtrend, 0 neither */
  const trend = (i: number): 1 | -1 | 0 => {
    if (i < 220) return 0;
    const p = c[i]!;
    const s50 = sma(i, 50);
    const s150 = sma(i, 150);
    const s200 = sma(i, 200);
    const was200 = sma(i - 21, 200);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = Math.max(0, i - 251); j <= i; j++) {
      if (c[j]! > hi) hi = c[j]!;
      if (c[j]! < lo) lo = c[j]!;
    }
    let rs: number | null = null;
    const k = i + shift;
    if (niftyCloses && i >= 126 && k >= 126 && k < niftyCloses.length) rs = p / c[i - 126]! - niftyCloses[k]! / niftyCloses[k - 126]!;
    const up = p > s150 && p > s200 && s150 > s200 && s200 > was200 && s50 > s150 && s50 > s200 && p > s50 && p >= lo * 1.3 && p >= hi * 0.75 && (rs == null || rs > 0);
    if (up) return 1;
    const dn = p < s150 && p < s200 && s150 < s200 && s200 < was200 && s50 < s150 && s50 < s200 && p < s50 && p <= hi * 0.7 && p <= lo * 1.25 && (rs == null || rs < 0);
    return dn ? -1 : 0;
  };
  const from50 = (i: number): number => (c[i]! / sma(i, 50) - 1) * 100;
  const near = (i: number, side: 1 | -1): boolean => from50(i) * side <= MILD_EXT_PCT;

  // the daily view of each past day, read only when a trade needs it, with nothing after that day
  const signs = new Map<number, number>();
  const signAt = (i: number): number => {
    let v = signs.get(i);
    if (v === undefined) {
      v = viewSign(primaryRead(candles.slice(0, i + 1), niftyCloses ? niftyCloses.slice(0, Math.max(0, i + 1 + shift)) : null));
      signs.set(i, v);
    }
    return v;
  };
  /** how far price had moved since that view began, the same cut-offs as the screen's timing */
  const phase = (i: number, side: 1 | -1): Phase => {
    let start = i;
    while (start > 0 && i - start < SIGNAL_LOOKBACK && start >= 175 && signAt(start - 1) === side) start--;
    const moved = (side * (c[i]! - c[start]!)) / atr[i]!;
    return moved < 0 ? 'NOT' : moved < TIMING_EARLY_ATR ? 'EARLY' : moved < TIMING_LATE_ATR ? 'MID' : 'LATE';
  };
  const timing = { 1: blankTiming(), '-1': blankTiming() };

  const tallies = { 1: { rule: blank(), any: blank() }, '-1': { rule: blank(), any: blank() } };
  const busy: Record<string, number> = {};
  for (let i = 220; i < n - 1; i++) {
    const t = trend(i);
    for (const side of [1, -1] as const) {
      for (const kind of ['rule', 'any'] as const) {
        const key = `${side}${kind}`;
        if ((busy[key] ?? 0) > i) continue;
        if (kind === 'rule' && !(t === side && near(i, side))) continue;
        const a = atr[i]!;
        if (!(a > 0)) continue;
        const entry = candles[i + 1]![1]; // the next day's open: the first price one could really have had
        const stop = entry - side * ATR_STOP_MULT * a;
        const goal = entry + side * ATR_TARGET_MULT * a;
        const risk = ATR_STOP_MULT * a;
        let out: number | null = null;
        let hit: 'target' | 'stop' | null = null;
        let j = i + 1;
        for (; j <= i + HOLD && j < n; j++) {
          const [, o, h, l] = candles[j]!;
          // a gap through a level fills at the open; a day touching both counts as the stop
          if (side === 1 ? l <= stop : h >= stop) { hit = 'stop'; out = side === 1 ? Math.min(o, stop) : Math.max(o, stop); break; }
          if (side === 1 ? h >= goal : l <= goal) { hit = 'target'; out = side === 1 ? Math.max(o, goal) : Math.min(o, goal); break; }
        }
        if (out == null) {
          if (i + HOLD >= n) continue; // still running: not a result yet
          out = c[i + HOLD]!;
          j = i + HOLD;
        }
        const r = (side * (out - entry)) / risk;
        count(tallies[`${side}` as '1' | '-1'][kind], hit, r);
        if (kind === 'rule') count(timing[`${side}` as '1' | '-1'][phase(i, side)], hit, r);
        busy[key] = j + 1; // one trade at a time, so the cases do not overlap
      }
    }
  }

  const last = n - 1;
  const t = trend(last);
  const side: 1 | -1 = t === -1 ? -1 : 1;
  const call: Call = t === 0 ? 'NONE' : near(last, side) ? (side === 1 ? 'BUY' : 'SELL') : side === 1 ? 'WAIT_BUY' : 'WAIT_SELL';
  const a = atr[last]!;
  const entry = t === 0 || !(a > 0) ? null : call === 'BUY' || call === 'SELL' ? c[last]! : sma(last, 50) * (1 + (side * MILD_EXT_PCT) / 100);
  const pick = tallies[`${side}` as '1' | '-1'];
  return {
    call,
    entry,
    stop: entry == null ? null : entry - side * ATR_STOP_MULT * a,
    target: entry == null ? null : entry + side * ATR_TARGET_MULT * a,
    from50: Math.round(from50(last) * 10) / 10,
    rule: pick.rule,
    any: pick.any,
    timing: timing[`${side}` as '1' | '-1'],
  };
}
