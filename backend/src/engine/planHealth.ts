/**
 * Is the plan still behaving as expected? A status from plain rules on the plan's own levels, the 5-minute candles and the lean of the signals.
 * The numbers (half the risk, 30 minutes, two candles) are starting values, not tested; every warning is logged so they can be judged.
 */
export type Status = 'WAITING' | 'ON TRACK' | 'NOT CONFIRMING' | 'GOING AGAINST YOU' | 'TREND CHANGED' | 'PROTECT PROFIT' | 'BOOK SOME?' | 'DO NOT CHASE' | 'POOR ENTRY' | 'STOPPED';
export type Tone = 'flat' | 'up' | 'warn' | 'orange' | 'red' | 'blue';

export const AGAINST_SHARE = 0.5;
export const GIVE_BACK_SHARE = 0.5;
export const STALL_MIN = 30;
export const STALL_SHARE = 0.25;
export const FLIP_CANDLES = 2;
export const CHASE_SHARE = 0.75;
export const BOUNCE_SHARE = 0.25;

export interface HealthIn {
  long: boolean;
  entry: number;
  stop: number;
  t1: number | null;
  price: number;
  /** today's finished 5-minute candles, oldest first: [time, open, high, low, close] */
  candles: readonly (readonly (string | number | undefined)[])[];
  /** how many finished candles in a row the signals have leaned the other way */
  against: number;
  /** the futures reading: 1 long, -1 short, 0 unclear */
  futures: number;
  entered: boolean;
  minutesIn: number;
  /** the best price seen since entry */
  best: number;
  t1Hit: boolean;
  /** your own entry ("I'm in"), which may be far from where the plan meant to enter */
  mine?: boolean;
  /** support and resistance prices seen today, for "book some" on your own entry */
  levels?: readonly number[];
}
export interface Health { status: Status; tone: Tone; reason: string; advice: string }

const f = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(n) < 1000 ? 1 : 0 });

export function planHealth(i: HealthIn): Health {
  const dir = i.long ? 1 : -1;
  const risk = Math.abs(i.entry - i.stop) || 1;
  const gain = (i.price - i.entry) * dir;
  const leanWord = i.long ? 'bearish' : 'bullish';
  const out = (status: Status, tone: Tone, reason: string, advice: string): Health => ({ status, tone, reason, advice });

  if (!i.entered) {
    if (i.against >= FLIP_CANDLES) return out('TREND CHANGED', 'red', `The signals have leaned ${leanWord} for ${i.against} candles.`, 'Do not take this plan.');
    if (i.t1 != null && Math.abs(i.t1 - i.entry) < risk) return out('POOR ENTRY', 'warn', `Target 1 is ${f(Math.abs(i.t1 - i.entry))} away but the stop risks ${f(risk)}.`, 'Skip this plan.');
    if (gain > CHASE_SHARE * risk) return out('DO NOT CHASE', 'flat', `Price ${f(i.price)} has moved away from the entry ${f(i.entry)}.`, 'Wait for a pullback or the next plan.');
    return out('WAITING', 'flat', `Waiting for price to reach ${f(i.entry)}.`, 'No trade yet.');
  }

  if ((i.price - i.stop) * dir <= 0) return out('STOPPED', 'red', `Price ${f(i.price)} is at or past the stop ${f(i.stop)}.`, 'The plan says exit.');
  if (i.t1Hit && (i.best - i.price) * dir >= GIVE_BACK_SHARE * risk) return out('PROTECT PROFIT', 'blue', `Target 1 was reached and price has come back from ${f(i.best)} to ${f(i.price)}.`, 'Book some, or move the stop to the entry.');
  if (i.against >= FLIP_CANDLES) return out('TREND CHANGED', 'red', `The signals have leaned ${leanWord} for ${i.against} candles.`, 'The reason for the trade is gone: the rules say exit.');

  // your trade is in profit, price reached a level on the way and has started to come back
  const back = (i.best - i.price) * dir;
  if (i.mine && gain > 0 && back >= BOUNCE_SHARE * risk) {
    const near = i.price * 0.0005;
    const touched = (i.levels ?? []).filter((l) => (l - i.entry) * dir >= BOUNCE_SHARE * risk && (i.best - l) * dir >= -near);
    if (touched.length) {
      const level = i.long ? Math.max(...touched) : Math.min(...touched);
      return out('BOOK SOME?', 'blue', `Price reached the level ${f(level)} and has come back from ${f(i.best)} to ${f(i.price)}.`, 'You are in profit: consider booking some, or moving your stop to the entry.');
    }
  }

  if (gain <= -AGAINST_SHARE * risk) return out('GOING AGAINST YOU', 'orange', `Price ${f(i.price)} is ${Math.round((-gain / risk) * 100)}% of the way to the stop ${f(i.stop)}.`, 'Get ready to exit. Do not move the stop further away.');
  const n = i.candles.length;
  if (n >= 7) {
    const vwap = i.candles.reduce((a, k) => a + (Number(k[2]) + Number(k[3]) + Number(k[4])) / 3, 0) / n;
    const before = i.candles.slice(n - 7, n - 1);
    const swing = i.long ? Math.min(...before.map((k) => Number(k[3]))) : Math.max(...before.map((k) => Number(k[2])));
    const close = Number(i.candles[n - 1]![4]);
    if ((close - vwap) * dir < 0 && (close - swing) * dir < 0 && gain < 0) return out('GOING AGAINST YOU', 'orange', `A 5-minute candle closed ${i.long ? 'below' : 'above'} the day's average and the last swing (${f(swing)}).`, 'Get ready to exit. Do not move the stop further away.');
  }

  // your own entry can leave far more to lose than to gain, however well price is behaving
  if (i.mine && i.t1 != null && !i.t1Hit) {
    const toStop = (i.entry - i.stop) * dir;
    const toTarget = Math.max(0, (i.t1 - i.entry) * dir);
    if (toTarget < 0.5 * toStop) return out('POOR ENTRY', 'orange', `From your price you risk ${f(toStop)} to the stop to make ${f(toTarget)} to target 1.`, 'Not worth holding on this plan: consider getting out.');
  }
  if (i.futures === -dir) return out('NOT CONFIRMING', 'warn', `Futures now read ${i.long ? 'short' : 'long'}.`, 'Do not add. Consider a smaller size.');
  if (i.minutesIn >= STALL_MIN && gain < STALL_SHARE * risk && !i.t1Hit) return out('NOT CONFIRMING', 'warn', `${i.minutesIn} minutes in and price has gone nowhere.`, 'Do not add. Consider a smaller size.');
  return out('ON TRACK', 'up', `Price ${f(i.price)}, ${gain >= 0 ? 'in your favour' : 'a little against'} by ${f(Math.abs(gain))}.`, i.mine ? `Hold. The stop stays at ${f(i.stop)}.` : 'This follows the plan, not a trade of yours.');
}
