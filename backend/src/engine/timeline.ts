/**
 * The day of one instrument as a list of changes: price events and futures readings from candles, calls and plans from the app's own reads replayed step
 * by step, and the user's orders. It is a recalculation after the fact, not a recording of what a screen showed.
 */
import type { Candle } from '../kite/client.js';

export type Group = 'price' | 'signals' | 'plan' | 'futures' | 'orders';
export interface TimelineEvent { t: string; group: Group; tone: 'up' | 'dn' | 'flat'; title: string; detail?: string; borderline?: boolean }

/** what the app would have read at one time of the day */
export interface Step {
  t: string;
  price: number | null;
  call: string;
  net: number | null;
  agree: number;
  voting: number;
  deadZone: boolean;
  plan: { long: boolean; entry: number; stop: number; t1: number | null } | null;
  remark: string | null;
  /** how many of the five entry checks passed (null without a plan) */
  passed: number | null;
  failed?: string;
}

export interface Order { time: string; side: string; qty: number; price: number; symbol: string }

export interface Levels { ast: number; aso: number; bso: number; bst: number }

const hm = (k: Candle): string => String(k[0]).slice(11, 16);
const addMin = (t: string, n: number): string => {
  const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) + n;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
export const px = (n: number): string => (Math.abs(n) < 1000 ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : Math.round(n).toLocaleString('en-IN'));
const pct = (a: number, b: number): string => `${a >= b ? '+' : ''}${(((a - b) / b) * 100).toFixed(2)}%`;

/** price events from the day's finished 5-minute candles; each is stamped with the time its candle closed */
export function priceEvents(c: Candle[], prevClose: number | null, levels: Levels | null, zone: string | null): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  const first = c[0];
  if (!first) return out;
  const ev = (t: string, tone: TimelineEvent['tone'], title: string, detail?: string): void => void out.push({ t, group: 'price', tone, title, detail });
  const open = first[1];
  ev(hm(first), prevClose ? (open > prevClose ? 'up' : open < prevClose ? 'dn' : 'flat') : 'flat', `Opened ${px(open)}`, prevClose ? `${pct(open, prevClose)} from the previous close` : undefined);
  if (zone) ev(addMin(hm(first), 5), /^A/.test(zone) ? 'up' : zone === 'B/W' ? 'flat' : 'dn', `First candle closed ${zone}`);

  if (c.length >= 3) {
    const hi = Math.max(c[0]![2], c[1]![2], c[2]![2]);
    const lo = Math.min(c[0]![3], c[1]![3], c[2]![3]);
    let up = false;
    let dn = false;
    for (const k of c.slice(3)) {
      if (!up && k[4] > hi) { up = true; ev(addMin(hm(k), 5), 'up', `Broke above the opening range ${px(hi)}`); }
      if (!dn && k[4] < lo) { dn = true; ev(addMin(hm(k), 5), 'dn', `Broke below the opening range ${px(lo)}`); }
    }
  }
  if (levels) {
    // each level once, the first time a candle closes beyond it (the first candle only sets the zone)
    for (const [label, level, dir] of [['ASO', levels.aso, 1], ['AST', levels.ast, 1], ['BSO', levels.bso, -1], ['BST', levels.bst, -1]] as const) {
      const k = c.slice(1).find((x) => (x[4] - level) * dir >= 0);
      if (k) ev(addMin(hm(k), 5), dir > 0 ? 'up' : 'dn', `Closed ${dir > 0 ? 'above' : 'below'} ${label} ${px(level)}`);
    }
  }
  // the heaviest candles against the ten before them
  const spikes = c.map((k, i) => {
    const before = c.slice(Math.max(0, i - 10), i);
    const avg = before.length >= 6 ? before.reduce((a, x) => a + x[5], 0) / before.length : 0;
    return { k, times: avg > 0 ? k[5] / avg : 0 };
  }).filter((x) => x.times >= 3).sort((a, b) => b.times - a.times).slice(0, 4);
  for (const s of spikes) ev(addMin(hm(s.k), 5), s.k[4] >= s.k[1] ? 'up' : 'dn', `Volume spike, ${s.times.toFixed(1)} × usual`, `candle closed ${s.k[4] >= s.k[1] ? 'up' : 'down'} at ${px(s.k[4])}`);

  const high = c.reduce((a, k) => (k[2] > a[2] ? k : a), first);
  const low = c.reduce((a, k) => (k[3] < a[3] ? k : a), first);
  ev(addMin(hm(high), 5), 'flat', `High of the day so far ${px(high[2])}`);
  ev(addMin(hm(low), 5), 'flat', `Low of the day so far ${px(low[3])}`);
  return out;
}

const callTone = (c: string): TimelineEvent['tone'] => (/LONG/.test(c) ? 'up' : /SHORT/.test(c) ? 'dn' : 'flat');
/** a net this close to the cut-off (0.2) could fall either way with the inputs a rebuild lacks */
export const borderline = (net: number | null): boolean => net != null && Math.abs(Math.abs(net) - 0.2) < 0.05;

/** call and dead-zone changes. A call that is gone again at the very next step is folded into one "flickered" line. */
export function signalEvents(steps: Step[]): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  let held = '';
  let zone: boolean | null = null;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!;
    if (zone !== null && s.deadZone !== zone) out.push({ t: s.t, group: 'signals', tone: 'flat', title: s.deadZone ? 'Entered the dead zone' : 'Left the dead zone' });
    zone = s.deadZone;
    if (!s.call || s.call === held) continue;
    const next = steps[i + 1];
    if (held && next && next.call === held) {
      out.push({ t: s.t, group: 'signals', tone: 'flat', title: `Call flickered to ${s.call} and back`, borderline: borderline(s.net) });
      continue;
    }
    out.push({ t: s.t, group: 'signals', tone: callTone(s.call), title: held ? `Call changed: ${held} → ${s.call}` : `First call: ${s.call}`, detail: `${s.agree} of ${s.voting} signal groups agree${s.price != null ? `, price ${px(s.price)}` : ''}`, borderline: borderline(s.net) });
    held = s.call;
  }
  return out;
}

/** how one plan of the day ended. MISSED / WAITING: its entry was never reached, so it was no trade */
export type Outcome = 'TARGET' | 'STOP' | 'DROPPED' | 'OPEN' | 'MISSED' | 'WAITING';
export interface PlanRecord { t: string; long: boolean; entry: number; stop: number; t1: number | null; outcome: Outcome; ended: string | null }

/**
 * The plan story. The first plan of a direction is held (as the app holds it), so small moves of its levels are not events; it ends at its stop, its target
 * or when the direction goes.
 */
export function planStory(steps: Step[], candles: Candle[]): { events: TimelineEvent[]; plans: PlanRecord[] } {
  const out: TimelineEvent[] = [];
  const plans: PlanRecord[] = [];
  interface Held { long: boolean; entry: number; stop: number; t1: number | null; at: string; zone: boolean; ready: boolean; rec: PlanRecord }
  let p: Held | null = null;
  const ev = (t: string, tone: TimelineEvent['tone'], title: string, detail?: string): void => void out.push({ t, group: 'plan', tone, title, detail });
  const side = (l: boolean): string => (l ? 'LONG' : 'SHORT');
  const end = (rec: PlanRecord, outcome: Outcome, at: string): void => {
    rec.outcome = outcome;
    rec.ended = at;
  };
  let prevT = '';
  for (const s of steps) {
    if (p) {
      // candles finished between the last step and this one
      const long: boolean = p.long;
      const dir = long ? 1 : -1;
      for (const k of candles.filter((x) => hm(x) >= (prevT || p!.at) && hm(x) < s.t)) {
        if (!p) break;
        const touched: boolean = (long ? k[3] : -k[2]) <= p.entry * dir;
        let entryNow = false;
        if (!p.zone && touched) { p.zone = true; entryNow = true; ev(addMin(hm(k), 5), 'flat', `Entry zone reached ${px(p.entry)}`); }
        const at = addMin(hm(k), 5);
        if (long ? k[3] <= p.stop : k[2] >= p.stop) {
          ev(at, 'dn', p.zone ? `Stop hit ${px(p.stop)}` : `Price passed the stop ${px(p.stop)} before the entry`);
          end(p.rec, p.zone ? 'STOP' : 'MISSED', at);
          p = null;
        } else if (!entryNow && p.t1 != null && (long ? k[2] >= p.t1 : k[3] <= p.t1)) {
          // not on the candle that gave the entry: which came first inside it is unknown
          ev(at, p.zone ? 'up' : 'flat', p.zone ? `Target 1 reached ${px(p.t1)}` : `Target 1 ${px(p.t1)} reached without an entry`);
          end(p.rec, p.zone ? 'TARGET' : 'MISSED', at);
          p = null;
        }
      }
    }
    prevT = s.t;
    if (p && (!s.plan || s.plan.long !== p.long)) {
      ev(s.t, 'flat', `${side(p.long)} plan dropped`, s.plan ? 'the direction flipped' : 'no clear direction');
      end(p.rec, p.zone ? 'DROPPED' : 'MISSED', s.t);
      p = null;
    }
    if (!p && s.plan) {
      const rec: PlanRecord = { t: s.t, long: s.plan.long, entry: s.plan.entry, stop: s.plan.stop, t1: s.plan.t1, outcome: 'WAITING', ended: null };
      plans.push(rec);
      p = { ...s.plan, at: s.t, zone: false, ready: false, rec };
      ev(s.t, s.plan.long ? 'up' : 'dn', `Plan: ${side(s.plan.long)} · entry ${px(s.plan.entry)} · stop ${px(s.plan.stop)}${s.plan.t1 != null ? ` · T1 ${px(s.plan.t1)}` : ''}`);
    }
    if (p && !p.ready && s.passed === 5) {
      p.ready = true;
      ev(s.t, p.long ? 'up' : 'dn', 'Entry check READY (5 of 5)', s.price != null ? `at ${px(s.price)}` : undefined);
    }
  }
  if (p && p.zone) p.rec.outcome = 'OPEN';
  return { events: out, plans };
}

export const planEvents = (steps: Step[], candles: Candle[]): TimelineEvent[] => planStory(steps, candles).events;

const WORDS: Record<string, string> = {
  LONG: 'Long build-up', SHORT: 'Short build-up', SHOT_COVERING: 'Short covering', LONG_UNWINDING: 'Long unwinding',
  BULLS_CONSOLIDATING: 'Bulls consolidating', BEARS_CONSOLIDATING: 'Bears consolidating', DEFENCE_BUY_ON_DECLINE: 'Buying on declines', DEFENCE_SELL_ON_RISE: 'Selling on rises',
};
const UP = new Set(['LONG', 'SHOT_COVERING', 'BULLS_CONSOLIDATING', 'DEFENCE_BUY_ON_DECLINE']);

/** futures readings that last at least two steps, so a single flicker is not an event */
export function futuresEvents(steps: Step[]): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  let held = '';
  for (let i = 0; i < steps.length; i++) {
    const r = steps[i]!.remark ?? '';
    if (!WORDS[r] || r === held) continue;
    if (i + 1 < steps.length && steps[i + 1]!.remark !== r) continue;
    out.push({ t: steps[i]!.t, group: 'futures', tone: UP.has(r) ? 'up' : 'dn', title: `Futures: ${WORDS[r]}` });
    held = r;
  }
  return out;
}

/** the user's own fills, with what the rebuilt read said at that moment */
export function orderEvents(orders: Order[], steps: Step[]): TimelineEvent[] {
  return orders.map((o) => {
    const s = [...steps].reverse().find((x) => x.t <= o.time);
    return {
      t: o.time, group: 'orders' as const, tone: o.side === 'BUY' ? 'up' as const : 'dn' as const,
      title: `You ${o.side === 'BUY' ? 'bought' : 'sold'} ${o.qty} ${o.symbol} at ${px(o.price)}`,
      detail: s ? `Rebuilt read at ${s.t}: ${s.call || 'no call'}${s.passed != null ? `, entry check ${s.passed} of 5` : ''}` : 'before the first read of the day',
    };
  });
}

/** newest first; within one time, orders and plan lines above the rest */
export function mergeEvents(...lists: TimelineEvent[][]): TimelineEvent[] {
  const rank: Record<Group, number> = { orders: 0, plan: 1, signals: 2, futures: 3, price: 4 };
  return lists.flat().sort((a, b) => b.t.localeCompare(a.t) || rank[a.group] - rank[b.group]);
}

/** the times of the day the app is replayed at: every 5 minutes from `from` to `to` inclusive */
export function stepTimes(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = from; t <= to; t = addMin(t, 5)) out.push(t);
  return out;
}
