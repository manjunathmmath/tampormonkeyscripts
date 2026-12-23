/**
 * Pullback or follow-through odds of an index, counted from its own daily history (a port of the old screener's bounceOdds.js), and a log of the
 * weighted positional readings so they can be tested against what the index did afterwards. Past frequencies, never a forecast.
 */
import type { Candle } from '../kite/client.js';

export const HORIZONS = [5, 10] as const;
/** fewer past cases than this say nothing */
export const MIN_CASES = 8;
const LOOKBACK_DAYS = 1900;
const MIN_BARS = 260;

export interface Odds { n: number; reversed: number; continued: number; neither: number; low: number; high: number }
export interface HorizonOdds { sessions: number; like: Odds | null; any: Odds | null; read: string }
export interface IndexOdds {
  name: string;
  asOf: string;
  close: number;
  /** below its 200-day average: the question is a bounce; above it: a pullback */
  side: 'above' | 'below';
  vs200Pct: number;
  /** the last 20 sessions' move, in average daily ranges */
  move20: number;
  atr: number;
  similar: string;
  horizons: HorizonOdds[];
}

interface Series { c: number[]; h: number[]; l: number[]; d: string[]; atr: (number | null)[]; sma: (number | null)[] }

function prepare(candles: Candle[]): Series {
  const c = candles.map((k) => k[4]);
  const h = candles.map((k) => k[2]);
  const l = candles.map((k) => k[3]);
  const d = candles.map((k) => String(k[0]).slice(0, 10));
  const atr: (number | null)[] = c.map(() => null);
  const sma: (number | null)[] = c.map(() => null);
  const tr: number[] = c.map(() => 0);
  let sumTr = 0;
  let sum = 0;
  for (let i = 0; i < c.length; i++) {
    sum += c[i]!;
    if (i >= 200) sum -= c[i - 200]!;
    if (i >= 199) sma[i] = sum / 200;
    if (!i) continue;
    tr[i] = Math.max(h[i]! - l[i]!, Math.abs(h[i]! - c[i - 1]!), Math.abs(l[i]! - c[i - 1]!));
    sumTr += tr[i]!;
    if (i > 14) sumTr -= tr[i - 14]!;
    if (i >= 14) atr[i] = sumTr / 14;
  }
  return { c, h, l, d, atr, sma };
}

function stateAt(s: Series, t: number): { side: 'above' | 'below'; z: number; vs: number } | null {
  const a = s.atr[t];
  const m = s.sma[t];
  if (t < 200 || a == null || m == null || !(a > 0)) return null;
  return { side: s.c[t]! < m ? 'below' : 'above', z: (s.c[t]! - s.c[t - 20]!) / a, vs: (s.c[t]! / m - 1) * 100 };
}

/** 95% range of a share (Wilson) */
export function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, mid - half) * 100, Math.min(1, mid + half) * 100];
}

function summarise(results: ('rev' | 'cont' | 'none')[]): Odds | null {
  const n = results.length;
  if (!n) return null;
  const count = (r: string): number => results.filter((x) => x === r).length;
  const rev = count('rev');
  const [low, high] = wilson(rev, n);
  const pct = (k: number): number => Math.round((k / n) * 100);
  return { n, reversed: pct(rev), continued: pct(count('cont')), neither: pct(count('none')), low: Math.round(low), high: Math.round(high) };
}

export function indexOdds(name: string, candles: Candle[]): IndexOdds | null {
  if (candles.length < MIN_BARS) return null;
  const s = prepare(candles);
  const last = candles.length - 1;
  const now = stateAt(s, last);
  if (!now) return null;
  const below = now.side === 'below';
  // "similar": at least 80% of today's stretch when it is already 2 ranges with the trend, else within 1 range of today's 20-day move
  const stretched = below ? now.z <= -2 : now.z >= 2;
  const match = (z: number): boolean => (stretched ? (below ? z <= now.z * 0.8 : z >= now.z * 0.8) : Math.abs(z - now.z) <= 1);
  const similar = stretched ? `it ${below ? 'fell' : 'rose'} at least ${Math.abs(now.z * 0.8).toFixed(1)} daily ranges over 20 sessions` : `its 20-session move was within 1 daily range of ${now.z >= 0 ? '+' : ''}${now.z.toFixed(1)}`;
  const horizons = HORIZONS.map((H): HorizonOdds => {
    const any: ('rev' | 'cont' | 'none')[] = [];
    const like: ('rev' | 'cont' | 'none')[] = [];
    let lastAny = -1e9;
    let lastLike = -1e9;
    for (let t = 200; t + H <= last; t++) {
      const st = stateAt(s, t);
      if (!st || st.side !== now.side) continue;
      // one case per window in each group, so the windows do not overlap
      const isAny = t - lastAny >= H;
      const isLike = match(st.z) && t - lastLike >= H;
      if (!isAny && !isLike) continue;
      const entry = s.c[t]!;
      const a = s.atr[t]!;
      let race: 'rev' | 'cont' | 'none' = 'none';
      for (let j = t + 1; j <= t + H && race === 'none'; j++) {
        const up = s.h[j]! >= entry + a;
        const dn = s.l[j]! <= entry - a;
        const rev = below ? up : dn;
        const cont = below ? dn : up;
        // a day touching both counts as no reversal
        if (cont) race = 'cont';
        else if (rev) race = 'rev';
      }
      if (isAny) { any.push(race); lastAny = t; }
      if (isLike) { like.push(race); lastLike = t; }
    }
    const l = summarise(like);
    const b = summarise(any);
    const word = below ? 'bounced first' : 'pulled back first';
    const read = !l || l.n < MIN_CASES || !b ? `Only ${l?.n ?? 0} similar cases: too few to say anything.`
      : l.low > b.high ? `${word}: ${l.reversed}% against ${b.reversed}% usually. Higher than usual beyond the uncertainty.`
      : l.high < b.low ? `${word}: ${l.reversed}% against ${b.reversed}% usually. Lower than usual beyond the uncertainty.`
      : `${word}: ${l.reversed}% against ${b.reversed}% usually. The ranges overlap: no clear difference from any other day.`;
    return { sessions: H, like: l, any: b, read };
  });
  return { name, asOf: s.d[last]!, close: s.c[last]!, side: now.side, vs200Pct: Math.round(now.vs * 10) / 10, move20: Math.round(now.z * 10) / 10, atr: Math.round(s.atr[last]! * 100) / 100, similar, horizons };
}

/** fewer similar days than this and the similarity is loosened */
export const NEXT_MIN = 40;

export interface NextDay {
  name: string;
  asOf: string;
  /** what made a past day "similar", in words */
  like: string;
  n: number;
  /** share of similar days after which the next day closed higher / lower, in % */
  up: number;
  down: number;
  low: number;
  high: number;
  /** the same share of up days across all days loaded */
  usualUp: number;
  usualN: number;
  /** the usual size of the next day's close-to-close move after similar days, in % */
  move: number;
  lean: 'up' | 'down' | 'none';
}

interface DayState { above200: boolean; above20: boolean; kind: -2 | -1 | 0 | 1 | 2; place: 0 | 1 | 2 }

function dayState(s: Series, sma20: (number | null)[], t: number): DayState | null {
  const a = s.atr[t];
  const m = s.sma[t];
  const m20 = sma20[t];
  if (t < 200 || a == null || m == null || m20 == null || !(a > 0)) return null;
  const chg = (s.c[t]! - s.c[t - 1]!) / a;
  const range = s.h[t]! - s.l[t]!;
  const at = range > 0 ? (s.c[t]! - s.l[t]!) / range : 0.5;
  return {
    above200: s.c[t]! >= m,
    above20: s.c[t]! >= m20,
    kind: chg <= -0.75 ? -2 : chg < -0.25 ? -1 : chg <= 0.25 ? 0 : chg < 0.75 ? 1 : 2,
    place: at < 1 / 3 ? 0 : at > 2 / 3 ? 2 : 1,
  };
}

const KIND = { '-2': 'fell hard', '-1': 'fell', '0': 'barely moved', '1': 'rose', '2': 'rose hard' } as const;
const PLACE = ['near its low', 'mid-range', 'near its high'] as const;

/** How often the next day closed higher after days that looked like the last one. Price only: a past frequency, never a forecast. */
export function nextDay(name: string, candles: Candle[]): NextDay | null {
  if (candles.length < MIN_BARS) return null;
  const s = prepare(candles);
  const sma20 = s.c.map((_, i) => (i >= 19 ? s.c.slice(i - 19, i + 1).reduce((a, b) => a + b, 0) / 20 : null));
  const last = candles.length - 1;
  const now = dayState(s, sma20, last);
  if (!now) return null;
  const past: { st: DayState; move: number }[] = [];
  for (let t = 200; t < last; t++) {
    const st = dayState(s, sma20, t);
    if (st) past.push({ st, move: (s.c[t + 1]! / s.c[t]! - 1) * 100 });
  }
  if (!past.length) return null;
  const kind = `it ${KIND[`${now.kind}`]}`;
  const trend = `${now.above200 ? 'above' : 'below'} its 200-day average`;
  const short = `${now.above20 ? 'above' : 'below'} its 20-day average`;
  // strictest first; loosened until there are enough cases to count
  const tries: [string, (x: DayState) => boolean][] = [
    [`${kind}, closed ${PLACE[now.place]}, ${short} and ${trend}`, (x) => x.kind === now.kind && x.place === now.place && x.above20 === now.above20 && x.above200 === now.above200],
    [`${kind}, ${short} and ${trend}`, (x) => x.kind === now.kind && x.above20 === now.above20 && x.above200 === now.above200],
    [`${kind}, ${trend}`, (x) => x.kind === now.kind && x.above200 === now.above200],
    [kind, (x) => x.kind === now.kind],
  ];
  let like = tries[tries.length - 1]!;
  let rows = past.filter((p) => like[1](p.st));
  for (const t of tries) {
    const r = past.filter((p) => t[1](p.st));
    if (r.length >= NEXT_MIN) { like = t; rows = r; break; }
  }
  if (!rows.length) return null;
  const share = (k: number, n: number): number => Math.round((k / n) * 100);
  const ups = rows.filter((r) => r.move > 0).length;
  const usual = past.filter((r) => r.move > 0).length;
  const [low, high] = wilson(ups, rows.length);
  const moves = rows.map((r) => Math.abs(r.move)).sort((a, b) => a - b);
  const usualPct = (usual / past.length) * 100;
  const lean = rows.length < NEXT_MIN ? 'none' : low > usualPct ? 'up' : high < usualPct ? 'down' : 'none';
  return {
    name, asOf: s.d[last]!, like: like[0], n: rows.length, up: share(ups, rows.length), down: share(rows.filter((r) => r.move < 0).length, rows.length),
    low: Math.round(low), high: Math.round(high), usualUp: share(usual, past.length), usualN: past.length, move: Math.round(moves[Math.floor(moves.length / 2)]! * 100) / 100, lean,
  };
}

export interface BreadthEntry { day: string; index: string; bull: number; bear: number; scanned: number; earlyUp: number; earlyDown: number; lateUp: number; lateDown: number }
export type LoggedEntry = BreadthEntry & { close: number | null; after5: number | null; after10: number | null };

export interface IndexOddsDeps {
  tokens: () => Record<string, number>;
  history: { candles(q: { token: number; interval: 'day'; from: string; to: string }): Promise<Candle[]> };
  store: { get<T>(key: string): T | undefined | null; set(key: string, value: unknown): void };
}

const KEY = 'breadth-log';
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export class IndexOddsService {
  constructor(private readonly d: IndexOddsDeps) {}

  private async daily(name: string, day: string): Promise<Candle[]> {
    const token = this.d.tokens()[name];
    if (!token) throw new Error(`No price history for ${name}`);
    const c = await this.d.history.candles({ token, interval: 'day', from: shift(day, -LOOKBACK_DAYS), to: day });
    return c.filter((k) => String(k[0]).slice(0, 10) <= day);
  }

  async odds(name: string, day: string): Promise<IndexOdds | { name: string; why: string }> {
    const o = indexOdds(name, await this.daily(name, day));
    return o ?? { name, why: 'Not enough daily history to count from.' };
  }

  async next(name: string, day: string): Promise<NextDay | { name: string; why: string }> {
    return nextDay(name, await this.daily(name, day)) ?? { name, why: 'Not enough daily history to count from.' };
  }

  /** keeps one reading per index and day (the latest), at most about a year of them */
  record(e: BreadthEntry): void {
    const all = (this.d.store.get<BreadthEntry[]>(KEY) ?? []).filter((x) => !(x.day === e.day && x.index === e.index));
    all.push(e);
    this.d.store.set(KEY, all.sort((a, b) => a.day.localeCompare(b.day)).slice(-600));
  }

  /** the logged readings with what the index did 5 and 10 sessions later (null while those sessions have not happened) */
  async log(day: string): Promise<LoggedEntry[]> {
    const all = this.d.store.get<BreadthEntry[]>(KEY) ?? [];
    const out: LoggedEntry[] = [];
    for (const index of [...new Set(all.map((x) => x.index))]) {
      const c = await this.daily(index, day).catch(() => [] as Candle[]);
      const at = new Map(c.map((k, i) => [String(k[0]).slice(0, 10), i]));
      for (const e of all.filter((x) => x.index === index)) {
        const i = at.get(e.day);
        const after = (n: number): number | null => (i != null && c[i + n] ? Math.round((c[i + n]![4] / c[i]![4] - 1) * 10000) / 100 : null);
        out.push({ ...e, close: i != null ? c[i]![4] : null, after5: after(5), after10: after(10) });
      }
    }
    return out.sort((a, b) => b.day.localeCompare(a.day) || a.index.localeCompare(b.index));
  }
}
