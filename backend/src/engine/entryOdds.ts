/**
 * "With this stop and this target, how often did price get to the target first?" counted from past 5-minute candles. Distances are measured in average
 * candle ranges, so a quiet day and a wild day compare. It is a past frequency of the distances alone: it does not look at the signals, so it is not the
 * chance that this plan wins.
 */
import type { Candle } from '../kite/client.js';

export const ATR_LEN = 14;
/** one past entry every this many candles (30 minutes), so neighbouring cases overlap less */
export const STEP = 6;
/** candles that must remain in the day after a past entry */
export const ROOM = 6;

export interface Odds {
  n: number;
  /** reached the target first, the stop first, or neither by the day's end */
  wins: number;
  losses: number;
  neither: number;
  /** average result of all cases in units of the stop distance (neither = closed at the day's last price), before costs */
  avgR: number;
}

/** average high − low of the candles up to and including `i` */
export function rangeAt(day: Candle[], i: number): number {
  const x = day.slice(Math.max(0, i - ATR_LEN + 1), i + 1);
  return x.length ? x.reduce((a, k) => a + (k[2] - k[3]), 0) / x.length : 0;
}

export function splitDays(candles: Candle[]): Candle[][] {
  const by = new Map<string, Candle[]>();
  for (const k of candles) {
    const d = String(k[0]).slice(0, 10);
    const list = by.get(d);
    if (list) list.push(k);
    else by.set(d, [k]);
  }
  return [...by.values()];
}

/** `stopMult` / `targetMult` are the distances in average candle ranges. A candle touching both counts as the stop. */
export function countOdds(days: Candle[][], long: boolean, stopMult: number, targetMult: number): Odds {
  const dir = long ? 1 : -1;
  let n = 0;
  let wins = 0;
  let losses = 0;
  let sum = 0;
  for (const day of days) {
    for (let i = ATR_LEN - 1; i < day.length - ROOM; i += STEP) {
      const atr = rangeAt(day, i);
      if (!(atr > 0)) continue;
      const entry = day[i]![4];
      const risk = stopMult * atr;
      const stop = entry - dir * risk;
      const target = entry + dir * targetMult * atr;
      n++;
      let done = false;
      for (let j = i + 1; j < day.length; j++) {
        const k = day[j]!;
        if (long ? k[3] <= stop : k[2] >= stop) { losses++; sum -= 1; done = true; break; }
        if (long ? k[2] >= target : k[3] <= target) { wins++; sum += targetMult / stopMult; done = true; break; }
      }
      if (!done) sum += ((day[day.length - 1]![4] - entry) * dir) / risk;
    }
  }
  return { n, wins, losses, neither: n - wins - losses, avgR: n ? Math.round((sum / n) * 100) / 100 : 0 };
}

/** a rough round-trip cost of one futures lot in rupees: brokerage, taxes, exchange charges. Slippage is not in it. */
export function roundTripRupees(value: number, mcx: boolean): number {
  return 47 + value * (mcx ? 0.000165 : 0.00056);
}
