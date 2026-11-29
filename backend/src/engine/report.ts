/**
 * The morning report's rules: a cheap screen over every F&O stock, the checks a name must pass to be listed as tradeable, and what happened afterwards.
 * Rules of thumb, not back-tested: the result is a filtered list to study, never a forecast.
 */
import type { Candle } from '../kite/client.js';

export const MAX_PICKS = 5;
/** names read in full (each needs its option chain, so this bounds the Kite calls) */
export const SHORTLIST_SIZE = 24;
/** shares traded by the time of the screen, in rupees, below which a stock is too thin to pick */
export const MIN_TURNOVER = 5e7;

export interface ScreenIn { name: string; ltp: number; open: number; prevClose: number; volume: number; zone: string | null }
export interface ScreenRow extends ScreenIn {
  changePct: number;
  /** change against NIFTY 50's change */
  relPct: number;
  turnover: number;
  /** positive = leaning up, negative = leaning down (−5 to +5) */
  points: number;
  dir: -1 | 0 | 1;
  why: string;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

export function screenRow(i: ScreenIn, niftyPct: number): ScreenRow {
  const changePct = i.prevClose ? ((i.ltp - i.prevClose) / i.prevClose) * 100 : 0;
  const relPct = changePct - niftyPct;
  const zone = i.zone === 'AST' ? 2 : i.zone === 'ASO' ? 1 : i.zone === 'BSO' ? -1 : i.zone === 'BST' ? -2 : 0;
  const rel = Math.abs(relPct) >= 1.2 ? 2 * Math.sign(relPct) : Math.abs(relPct) >= 0.5 ? Math.sign(relPct) : 0;
  const vsOpen = i.open ? (i.ltp > i.open * 1.001 ? 1 : i.ltp < i.open * 0.999 ? -1 : 0) : 0;
  const points = zone + rel + vsOpen;
  const turnover = i.volume * i.ltp;
  const why = [
    i.zone ? `9:15 close ${i.zone}` : 'no 9:15 zone',
    `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}% today (${relPct >= 0 ? '+' : ''}${relPct.toFixed(2)}% against NIFTY)`,
    vsOpen > 0 ? 'above the open' : vsOpen < 0 ? 'below the open' : 'at the open',
  ].join(', ');
  return { ...i, changePct: r2(changePct), relPct: r2(relPct), turnover, points, dir: points >= 3 ? 1 : points <= -3 ? -1 : 0, why };
}

/** the strongest leaners with enough trading, split between both sides so one direction cannot fill the list */
export function shortlist(rows: ScreenRow[], size = SHORTLIST_SIZE, minTurnover = MIN_TURNOVER): ScreenRow[] {
  const side = (d: 1 | -1): ScreenRow[] => rows.filter((r) => r.dir === d && r.turnover >= minTurnover).sort((a, b) => Math.abs(b.points) - Math.abs(a.points) || b.turnover - a.turnover);
  const up = side(1);
  const dn = side(-1);
  const half = Math.ceil(size / 2);
  const nUp = Math.min(up.length, Math.max(half, size - dn.length));
  return [...up.slice(0, nUp), ...dn.slice(0, size - nUp)];
}

/** the daily-chart (positional) view of a name at the previous close */
export interface Trend { verdict: string; dir: -1 | 0 | 1; conviction: number | null; timing: string | null; entry?: number | null; stop?: number | null; target?: number | null }
export type Agreement = 'WITH' | 'NONE' | 'AGAINST';

export function trendOf(r: { verdict: string; convictionPct?: number | null; since: { label: string } | null; entry?: number | null; stop?: number | null; target?: number | null }): Trend {
  const v = r.verdict.toUpperCase();
  const dir = /BUY|LONG/.test(v) ? 1 : /SELL|SHORT/.test(v) ? -1 : 0;
  return { verdict: r.verdict, dir, conviction: r.convictionPct ?? null, timing: r.since?.label ?? null, entry: r.entry ?? null, stop: r.stop ?? null, target: r.target ?? null };
}

/** does the intraday direction go with the daily one? It ranks the list; it never blocks a name. */
export const agreement = (dir: -1 | 0 | 1, t: Trend | null | undefined): Agreement => (!t || !t.dir || !dir ? 'NONE' : t.dir === dir ? 'WITH' : 'AGAINST');
export const AGREE_ORDER: Record<Agreement, number> = { WITH: 0, NONE: 1, AGAINST: 2 };

export type CheckKey = 'signals' | 'market' | 'entry' | 'stop' | 'reward' | 'liquidity' | 'size';
export interface Check { key: CheckKey; label: string; ok: boolean; text: string }
export type Call = 'TRADE' | 'WAIT' | 'AVOID';

export interface JudgeIn {
  dir: 1 | -1;
  isIndex: boolean;
  consensus: { outcome: string; agree: number; voting: number; thin: boolean } | null;
  /** the NIFTY 50 consensus outcome (the market) */
  market: string | null;
  plan: { long: boolean; entry: number; stop: number; t1: number | null } | null;
  spot: number | null;
  /** average high − low of the recent 5-minute candles */
  candleRange: number | null;
  turnover: number | null;
  /** an option near the money has a traded price */
  optionsTrade: boolean | null;
  /** what fits the loss limit, in words, or null when nothing does */
  fits: string | null;
  budget: number | null;
}

const wants = (d: 1 | -1): string => (d > 0 ? 'GO LONG' : 'GO SHORT');

export function judge(i: JudgeIn): { checks: Check[]; call: Call; headline: string } {
  const checks: Check[] = [];
  const add = (key: CheckKey, label: string, ok: boolean, text: string): void => void checks.push({ key, label, ok, text });
  const c = i.consensus;
  add('signals', 'Signals agree', !!c && c.outcome === wants(i.dir) && !c.thin,
    !c ? 'The signals could not be read.' : `${c.outcome}: ${c.agree} of ${c.voting} independent groups${c.thin ? ' (too few to rely on)' : ''}.`);
  const against = i.market === wants(i.dir > 0 ? -1 : 1);
  add('market', 'Market not against it', !!i.market && !against, !i.market ? 'The market read is missing.' : `NIFTY 50 reads ${i.market}.`);
  const p = i.plan && i.plan.long === i.dir > 0 ? i.plan : null;
  let entryOk = false;
  let entryText = 'No plan in this direction yet.';
  if (p && i.spot) {
    const past = p.t1 != null && (i.spot - p.t1) * i.dir >= 0;
    const broken = (i.spot - p.stop) * i.dir <= 0;
    const away = (Math.abs(i.spot - p.entry) / i.spot) * 100;
    entryOk = !past && !broken && away <= 0.5;
    entryText = past ? 'Price is already past the first target: the entry is gone.' : broken ? 'Price is beyond the stop: the plan no longer holds.' : away <= 0.5 ? `Price is ${away.toFixed(2)}% from the entry.` : `Price is ${away.toFixed(2)}% from the entry: wait for it.`;
  }
  add('entry', 'Entry still available', entryOk, entryText);
  const risk = p ? Math.abs(p.entry - p.stop) : 0;
  add('stop', 'Stop beyond normal movement', !!p && !!i.candleRange && risk >= i.candleRange,
    !p ? 'No stop yet.' : !i.candleRange ? 'The usual candle range is not known yet.' : `Stop ${risk.toFixed(2)} away; a usual 5-minute candle spans ${i.candleRange.toFixed(2)}.`);
  const rr = p && p.t1 != null && risk ? Math.abs(p.t1 - p.entry) / risk : null;
  add('reward', 'Reward at least 1.5 × risk', rr != null && rr >= 1.5, rr == null ? 'No target yet.' : `First target is ${rr.toFixed(1)} × the stop distance.`);
  const liquid = i.optionsTrade === true && (i.isIndex || (i.turnover ?? 0) >= MIN_TURNOVER);
  add('liquidity', 'Enough trading', liquid,
    i.isIndex ? (i.optionsTrade ? 'Options near the money are trading.' : 'No option price near the money.') : `₹${((i.turnover ?? 0) / 1e7).toFixed(1)} crore traded${i.optionsTrade ? ', options have prices' : ', no usable option price'}.`);
  add('size', 'Fits your loss limit', !!i.fits, !i.budget ? 'Set your loss limit in Settings.' : i.fits ?? `Not even one lot stays within ₹${Math.round(i.budget).toLocaleString('en-IN')}.`);

  const failed = checks.filter((x) => !x.ok);
  const core = checks.filter((x) => x.key === 'signals' || x.key === 'market').every((x) => x.ok);
  const call: Call = !failed.length ? 'TRADE' : core && failed.length <= 2 ? 'WAIT' : 'AVOID';
  const headline = call === 'TRADE' ? 'Passes all seven checks' : `${call === 'WAIT' ? 'Not yet' : 'Leave it'}: ${failed.map((x) => x.label.toLowerCase()).join(', ')} not met`;
  return { checks, call, headline };
}

export type Outcome = 'TARGET' | 'STOPPED' | 'OPEN' | 'NOT ENTERED';
export interface FollowUp { outcome: Outcome; movePct: number; text: string }

/** What happened after a pick: did price reach the entry, then the stop or the first target (the stop counts first inside one candle). `candles` start after the pick. */
export function followUp(p: { dir: 1 | -1; price: number; entry: number; stop: number; t1: number | null }, candles: Candle[]): FollowUp {
  const last = candles[candles.length - 1];
  const movePct = last ? r2(((last[4] - p.price) / p.price) * 100 * p.dir) : 0;
  const long = p.dir > 0;
  // an entry beyond the price at the pick time is waiting for a pullback (or rally); at the price it is already in
  const pull = long ? p.entry < p.price : p.entry > p.price;
  let inAt = Math.abs(p.entry - p.price) / p.price <= 0.0015;
  let outcome: Outcome = 'NOT ENTERED';
  for (const c of candles) {
    if (!inAt) inAt = pull ? (long ? c[3] <= p.entry : c[2] >= p.entry) : long ? c[2] >= p.entry : c[3] <= p.entry;
    if (!inAt) continue;
    outcome = 'OPEN';
    if (long ? c[3] <= p.stop : c[2] >= p.stop) { outcome = 'STOPPED'; break; }
    if (p.t1 != null && (long ? c[2] >= p.t1 : c[3] <= p.t1)) { outcome = 'TARGET'; break; }
  }
  if (outcome === 'NOT ENTERED' && inAt) outcome = 'OPEN';
  const text = { TARGET: 'Reached the first target', STOPPED: 'Hit the stop', OPEN: 'Entered, neither stop nor target yet', 'NOT ENTERED': 'Never reached the entry' }[outcome];
  return { outcome, movePct, text: `${text}. Price moved ${movePct >= 0 ? '+' : ''}${movePct}% in the picked direction since the report.` };
}

/** average high − low of the last candles */
export function candleRange(c: Candle[], n = 14): number | null {
  const x = c.slice(-n).filter((k) => k[2] > k[3]);
  return x.length >= 2 ? x.reduce((a, k) => a + (k[2] - k[3]), 0) / x.length : null;
}
