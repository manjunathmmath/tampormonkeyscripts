/**
 * The pure parts of the chart insights: what an option position is worth at the plan's levels, the open-interest "movie", similar past days, and the
 * markers of what changed during a day. All of it is arithmetic on candles and chains: descriptive, never a forecast, and never an order.
 */
import type { Candle } from '../kite/client.js';
import { bsPrice, calcIV } from './optionChain.js';

const RATE = 0.065;
const hm = (c: Candle): string => String(c[0]).slice(11, 16);
const dayOfC = (c: Candle): string => String(c[0]).slice(0, 10);
const r2 = (n: number): number => Math.round(n * 100) / 100;

// ───────────────────────── option ticket ─────────────────────────

export interface TicketLeg { type: 'CE' | 'PE'; side: 'BUY' | 'SELL'; strike: number; premium: number | null }
export interface TicketPoint {
  /** underlying price */
  at: number;
  /** estimated profit (+) or loss (-) per lot in rupees, against getting in at the plan entry */
  pnl: number;
}
export interface TicketEstimate {
  /** net premium per unit at the plan entry: positive is paid, negative is received */
  netAtEntry: number;
  stop: TicketPoint;
  t1: TicketPoint | null;
  t2: TicketPoint | null;
}

/**
 * Re-prices each leg (Black-Scholes, with the volatility its last premium implies) at the entry, stop and targets. Time and volatility are held still,
 * so a slow move costs a bought option more than shown. null when any leg has no usable premium.
 */
export function estimateTicket(legs: TicketLeg[], o: { spot: number; years: number; multiplier: number; entry: number; stop: number; t1: number | null; t2: number | null }): TicketEstimate | null {
  const iv: number[] = [];
  for (const l of legs) {
    const v = l.premium == null ? null : calcIV(l.premium, o.spot, l.strike, o.years, RATE, l.type === 'CE');
    if (v == null) return null;
    iv.push(v);
  }
  if (!legs.length) return null;
  const net = (s: number): number => legs.reduce((a, l, i) => a + (l.side === 'BUY' ? 1 : -1) * bsPrice(s, l.strike, o.years, RATE, iv[i]!, l.type === 'CE'), 0);
  const base = net(o.entry);
  const pt = (at: number): TicketPoint => ({ at, pnl: Math.round((net(at) - base) * o.multiplier) });
  return { netAtEntry: r2(base), stop: pt(o.stop), t1: o.t1 == null ? null : pt(o.t1), t2: o.t2 == null ? null : pt(o.t2) };
}

// ───────────────────────── open interest through the day ─────────────────────────

export interface OiMovieRow { STRIKE: string | number; currDataCE: Candle[]; currDataPE: Candle[]; prevDataCE: Candle[]; prevDataPE: Candle[] }
export interface OiMovie {
  times: string[];
  spot: number[];
  strikes: number[];
  /** [strike][time] open interest, in `unit` */
  ce: number[][];
  pe: number[][];
  /** the previous day's closing open interest per strike */
  prevCe: number[];
  prevPe: number[];
  unit: 'lakh' | 'thousand';
}

export function oiMovie(rows: OiMovieRow[], spotCandles: Candle[], mcx: boolean): OiMovie {
  const div = mcx ? 1000 : 100000;
  const day = spotCandles.length ? dayOfC(spotCandles[spotCandles.length - 1]!) : '';
  const spot = spotCandles.filter((c) => dayOfC(c) === day);
  const times = spot.map(hm);
  const sorted = [...rows].sort((a, b) => Number(a.STRIKE) - Number(b.STRIKE));
  const lastOi = (c: Candle[]): number => (c.length ? ((c[c.length - 1]![6] as number) || 0) / div : 0);
  const series = (cur: Candle[], prev: number): number[] => {
    const by = new Map(cur.filter((c) => dayOfC(c) === day && c[6] != null).map((c) => [hm(c), (c[6] as number) / div]));
    let held = prev;
    return times.map((t) => {
      held = by.get(t) ?? held; // a strike that did not trade in a slot keeps its last open interest
      return r2(held);
    });
  };
  const prevCe = sorted.map((r) => r2(lastOi(r.prevDataCE)));
  const prevPe = sorted.map((r) => r2(lastOi(r.prevDataPE)));
  return {
    times,
    spot: spot.map((c) => c[4]),
    strikes: sorted.map((r) => Number(r.STRIKE)),
    ce: sorted.map((r, i) => series(r.currDataCE, prevCe[i]!)),
    pe: sorted.map((r, i) => series(r.currDataPE, prevPe[i]!)),
    prevCe,
    prevPe,
    unit: mcx ? 'thousand' : 'lakh',
  };
}

// ───────────────────────── days like today ─────────────────────────

export interface DayShape { day: string; gap: number; move: number; range: number; after: number; path: [string, number][] }
export interface LikeStats { n: number; up: number; down: number; median: number; best: number; worst: number }
export interface DaysLike {
  at: string;
  today: { gap: number; move: number; range: number; path: [string, number][] };
  matches: (DayShape & { distance: number })[];
  similar: LikeStats | null;
  /** every past day measured from the same time: the figure the matches have to beat */
  all: LikeStats | null;
  scanned: number;
}

const median = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const stats = (d: DayShape[]): LikeStats | null => {
  if (!d.length) return null;
  const a = d.map((x) => x.after);
  return { n: a.length, up: a.filter((x) => x > 0).length, down: a.filter((x) => x < 0).length, median: r2(median(a)), best: r2(Math.max(...a)), worst: r2(Math.min(...a)) };
};
const mins = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function shape(cs: Candle[], prevClose: number, at: string): { gap: number; move: number; range: number; px: number } | null {
  const upto = cs.filter((c) => hm(c) <= at);
  const last = upto[upto.length - 1];
  if (!last || !prevClose || mins(at) - mins(hm(last)) > 15) return null;
  const open = upto[0]![1];
  const hi = Math.max(...upto.map((c) => c[2]));
  const lo = Math.min(...upto.map((c) => c[3]));
  return { gap: ((open - prevClose) / prevClose) * 100, move: ((last[4] - open) / open) * 100, range: ((hi - lo) / open) * 100, px: last[4] };
}
const pathOf = (cs: Candle[]): [string, number][] => cs.map((c) => [hm(c), r2(((c[4] - cs[0]![1]) / cs[0]![1]) * 100)]);

/** Past days whose opening gap, move since the open and range up to the same time were closest to today's. `candles` are 5-minute candles of many days, today included. */
export function daysLike(candles: Candle[], today: string, at: string, opts: { limit?: number; maxDistance?: number } = {}): DaysLike | null {
  const byDay = new Map<string, Candle[]>();
  for (const c of candles) {
    const d = dayOfC(c);
    if (d > today) continue;
    (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(c);
  }
  const days = [...byDay.keys()].sort();
  const now = byDay.get(today);
  const i = days.indexOf(today);
  if (!now || i < 1) return null;
  const todayPrev = byDay.get(days[i - 1]!)!;
  const t = shape(now, todayPrev[todayPrev.length - 1]![4], at);
  if (!t) return null;
  const past: DayShape[] = [];
  for (let k = 1; k < i; k++) {
    const cs = byDay.get(days[k]!)!;
    const prev = byDay.get(days[k - 1]!)!;
    const s = shape(cs, prev[prev.length - 1]![4], at);
    const close = cs[cs.length - 1]!;
    // the day has to go on for at least half an hour after the cut, or "how it finished" means nothing
    if (!s || mins(hm(close)) - mins(at) < 30) continue;
    past.push({ day: days[k]!, gap: r2(s.gap), move: r2(s.move), range: r2(s.range), after: r2(((close[4] - s.px) / s.px) * 100), path: pathOf(cs) });
  }
  const sd = (f: (d: DayShape) => number): number => {
    if (past.length < 2) return 1;
    const m = past.reduce((a, d) => a + f(d), 0) / past.length;
    return Math.sqrt(past.reduce((a, d) => a + (f(d) - m) ** 2, 0) / (past.length - 1)) || 1;
  };
  const [sg, sm, sr] = [sd((d) => d.gap), sd((d) => d.move), sd((d) => d.range)];
  const matches = past
    .map((d) => ({ ...d, distance: r2(Math.sqrt((((d.gap - t.gap) / sg) ** 2 + ((d.move - t.move) / sm) ** 2 + ((d.range - t.range) / sr) ** 2) / 3)) }))
    .filter((d) => d.distance <= (opts.maxDistance ?? 0.6))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, opts.limit ?? 15);
  return { at, today: { gap: r2(t.gap), move: r2(t.move), range: r2(t.range), path: pathOf(now.filter((c) => hm(c) <= at)) }, matches, similar: stats(matches), all: stats(past), scanned: past.length };
}

// ───────────────────────── move markers ─────────────────────────

export interface Marker {
  t: string;
  price: number;
  kind: 'average' | 'opening' | 'level' | 'wall' | 'squeeze' | 'news';
  dir: 1 | -1 | 0;
  /** two or three letters drawn on the chart */
  tag: string;
  text: string;
}
export interface MarkerInput {
  candles: Candle[];
  levels?: { aso: number | null; bso: number | null };
  movie?: OiMovie | null;
  /** today's 5-minute futures candles with open interest */
  futures?: Candle[];
  news?: { t: string; title: string }[];
}

export function dayMarkers(i: MarkerInput): Marker[] {
  const cs = i.candles;
  if (!cs.length) return [];
  const out: Marker[] = [];
  const fmt = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

  // the day average (typical price): a new side has to hold two closes, after six candles on the other side
  let sum = 0;
  let side = 0;
  let held = 0;
  let pending = 0;
  cs.forEach((c, k) => {
    sum += (c[2] + c[3] + c[4]) / 3;
    const avg = sum / (k + 1);
    const s = c[4] > avg ? 1 : c[4] < avg ? -1 : 0;
    if (!s) return;
    if (!side) { side = s; held = 1; return; }
    if (s === side) { held++; pending = 0; return; }
    pending++;
    if (pending >= 2) {
      if (held >= 6) out.push({ t: hm(c), price: c[4], kind: 'average', dir: s as 1 | -1, tag: 'AVG', text: s > 0 ? `Took back the day average (${fmt(avg)}) after ${held} candles below it.` : `Lost the day average (${fmt(avg)}) after ${held} candles above it.` });
      side = s;
      held = pending;
      pending = 0;
    }
  });

  const firstClose = (level: number, up: boolean, from = 1): Candle | undefined => cs.slice(from).find((c) => (up ? c[4] > level : c[4] < level));
  const add = (c: Candle | undefined, kind: Marker['kind'], dir: 1 | -1, tag: string, text: string): void => {
    if (c) out.push({ t: hm(c), price: c[4], kind, dir, tag, text });
  };
  const first = cs[0]!;
  add(firstClose(first[2], true), 'opening', 1, 'OR↑', `First close above the opening candle's high ${fmt(first[2])}.`);
  add(firstClose(first[3], false), 'opening', -1, 'OR↓', `First close below the opening candle's low ${fmt(first[3])}.`);
  if (i.levels?.aso != null) add(firstClose(i.levels.aso, true), 'level', 1, 'ASO', `First close above ASO ${fmt(i.levels.aso)}.`);
  if (i.levels?.bso != null) add(firstClose(i.levels.bso, false), 'level', -1, 'BSO', `First close below BSO ${fmt(i.levels.bso)}.`);

  // the strike holding the most open interest on each side: when it moves (and holds two candles), and when price closes through it
  const m = i.movie;
  if (m && m.strikes.length > 1) {
    const priceAt = new Map(cs.map((c) => [hm(c), c]));
    for (const [grid, label, through] of [[m.ce, 'call', 1], [m.pe, 'put', -1]] as const) {
      const top = m.times.map((_, t) => {
        let best = 0;
        for (let k = 1; k < m.strikes.length; k++) if (grid[k]![t]! > grid[best]![t]!) best = k;
        return m.strikes[best]!;
      });
      let wall = top[0]!;
      let broke = new Set<number>();
      for (let t = 1; t < m.times.length; t++) {
        const c = priceAt.get(m.times[t]!);
        if (!c) continue;
        if (top[t] !== wall && top[t + 1] === top[t]) {
          const up = top[t]! > wall;
          out.push({ t: m.times[t]!, price: c[4], kind: 'wall', dir: up ? 1 : -1, tag: label === 'call' ? 'CW' : 'PW', text: `Biggest ${label} open interest moved from ${fmt(wall)} to ${fmt(top[t]!)}.` });
          wall = top[t]!;
        }
        const prev = priceAt.get(m.times[t - 1]!);
        const crossed = prev && (through > 0 ? prev[4] <= wall && c[4] > wall : prev[4] >= wall && c[4] < wall);
        if (crossed && !broke.has(wall)) {
          broke.add(wall);
          out.push({ t: m.times[t]!, price: c[4], kind: 'wall', dir: through, tag: through > 0 ? 'C×' : 'P×', text: `Closed ${through > 0 ? 'above' : 'below'} the biggest ${label} open-interest strike ${fmt(wall)}.` });
        }
      }
    }
  }

  // price running while open interest falls: positions being closed
  const f = i.futures ?? [];
  let quiet = -1;
  for (let k = 3; k < f.length; k++) {
    const a = f[k - 3]!;
    const b = f[k]!;
    if (k <= quiet || a[6] == null || b[6] == null || !a[6]) continue;
    const dp = ((b[4] - a[4]) / a[4]) * 100;
    const doi = (((b[6] as number) - (a[6] as number)) / (a[6] as number)) * 100;
    if (Math.abs(dp) >= 0.25 && doi <= -0.5) {
      const up = dp > 0;
      const c = cs.find((x) => hm(x) === hm(b));
      out.push({ t: hm(b), price: c ? c[4] : b[4], kind: 'squeeze', dir: up ? 1 : -1, tag: up ? 'SC' : 'LU', text: `${up ? 'Short covering' : 'Long unwinding'}: futures ${up ? 'up' : 'down'} ${Math.abs(dp).toFixed(2)}% in 15 minutes while open interest fell ${Math.abs(doi).toFixed(1)}%.` });
      quiet = k + 6;
    }
  }

  // headlines published while the candles ran (an evening headline does not pile onto the last candle), one marker per candle
  const clock = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const end = clock(hm(cs[cs.length - 1]!)) + 5;
  const byCandle = new Map<Candle, string[]>();
  for (const n of i.news ?? []) {
    if (n.t < hm(first) || clock(n.t) >= end) continue;
    // the candle that was running when the headline came out
    let c = first;
    for (const x of cs) if (hm(x) <= n.t) c = x;
    byCandle.set(c, [...(byCandle.get(c) ?? []), `${n.t}: ${n.title}`]);
  }
  for (const [c, list] of byCandle) out.push({ t: hm(c), price: c[4], kind: 'news', dir: 0, tag: list.length > 1 ? `N${list.length}` : 'N', text: `${list.length > 1 ? 'Headlines' : 'Headline'} at ${list.join(' | ')}` });
  return out.sort((a, b) => a.t.localeCompare(b.t));
}
