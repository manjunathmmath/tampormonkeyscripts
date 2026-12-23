/**
 * One instruction per index: WAIT, READY, ENTER, HOLD or EXIT. The levels freeze when a call becomes READY and stay until it ends.
 * These rules are a starting point and are NOT back-tested: every ENTER is recorded so they can be judged.
 */
export interface TradeCandle { t: number; low: number; high: number; close: number }
export interface TradePlan { long: boolean; entry: number; stop: number; t1: number }
export interface TradeInput {
  now: number;
  /** IST "HH:MM" */
  hm: string;
  price: number;
  lean: number;
  futures: number;
  /** how many of the three indices lean the same way as this one, itself included */
  same: number;
  plan: TradePlan | null;
  /** today's candles that have closed, oldest first */
  candles: TradeCandle[];
}
export type ExitWhy = 'TARGET' | 'STOP' | 'SIGNALS' | 'TIME';
export interface Call { long: boolean; at: string; entry: number; stop: number; t1: number; exitAt?: string; exit?: number; why?: ExitWhy; r?: number }
export type Phase = 'WAIT' | 'READY' | 'ENTER' | 'HOLD' | 'EXIT';
export interface TradeState {
  phase: Phase;
  text: string;
  levels: TradePlan | null;
  /** when this phase began (ms) */
  since: number;
  /** the last closed candle already judged */
  seen: number;
  against: number;
  call: Call | null;
}

export const FIRST_CALL = '09:30';
export const LAST_CALL = '14:45';
export const CLOSE_OUT = '15:10';
const NEAR = 0.0015;
const AGAINST_CANDLES = 2;
const EXIT_SHOWN_MS = 10 * 60_000;

export const fresh = (now: number): TradeState => ({ phase: 'WAIT', text: 'Nothing to do.', levels: null, since: now, seen: 0, against: 0, call: null });
const f = (n: number): string => Math.round(n).toLocaleString('en-IN');
const word = (d: number): string => (d > 0 ? 'up' : d < 0 ? 'down' : 'no way');

/** the one direction the three checks agree on, or 0 with the reason */
export function agreed(i: Pick<TradeInput, 'lean' | 'futures' | 'same'>): { dir: number; why: string } {
  if (!i.lean) return { dir: 0, why: 'The market read has no direction.' };
  if (i.futures !== i.lean) return { dir: 0, why: `The market read points ${word(i.lean)} but the futures ${i.futures ? `point ${word(i.futures)}` : 'show no trend'}.` };
  if (i.same < 2) return { dir: 0, why: `Only this index points ${word(i.lean)}; it needs 2 of the 3.` };
  return { dir: i.lean, why: '' };
}

/** advance one index by one reading; `closed` is set on the reading where a call ends */
export function step(prev: TradeState, i: TradeInput): { state: TradeState; closed: Call | null } {
  const a = agreed(i);
  const last = i.candles[i.candles.length - 1];
  const newCandle = !!last && last.t !== prev.seen;
  const s: TradeState = { ...prev, seen: last?.t ?? prev.seen };
  const go = (phase: Phase, text: string, patch: Partial<TradeState> = {}): { state: TradeState; closed: Call | null } => ({
    state: { ...s, phase, text, since: phase === prev.phase ? prev.since : i.now, ...patch }, closed: null,
  });
  const wait = (text: string): { state: TradeState; closed: Call | null } => go('WAIT', text, { levels: null, against: 0, call: null });

  if (s.phase === 'ENTER' || s.phase === 'HOLD') {
    const c = s.call!;
    const d = c.long ? 1 : -1;
    if (newCandle) s.against = a.dir === -d ? s.against + 1 : 0;
    // only candles that began after the entry count; the price now covers the one still forming
    const after = i.candles.filter((k) => k.t >= prev.since);
    const low = Math.min(i.price, ...after.map((k) => k.low));
    const high = Math.max(i.price, ...after.map((k) => k.high));
    const stopped = c.long ? low <= c.stop : high >= c.stop;
    const hit = c.long ? high >= c.t1 : low <= c.t1;
    const why: ExitWhy | null = stopped ? 'STOP' : hit ? 'TARGET' : s.against >= AGAINST_CANDLES ? 'SIGNALS' : i.hm >= CLOSE_OUT ? 'TIME' : null;
    if (!why) {
      const holding = i.now - prev.since >= 5 * 60_000 || s.phase === 'HOLD';
      return { state: { ...s, phase: holding ? 'HOLD' : 'ENTER', text: holding ? `Hold the ${c.long ? 'long' : 'short'} from ${f(c.entry)}.` : `Enter ${c.long ? 'long' : 'short'} near ${f(c.entry)}.` }, closed: null };
    }
    const exit = why === 'STOP' ? c.stop : why === 'TARGET' ? c.t1 : i.price;
    const done: Call = { ...c, exitAt: i.hm, exit, why, r: Math.round((((exit - c.entry) * d) / (Math.abs(c.entry - c.stop) || 1)) * 100) / 100 };
    const text = { STOP: `Exit: the stop ${f(c.stop)} was hit.`, TARGET: `Exit: the target ${f(c.t1)} was reached.`, SIGNALS: 'Exit: the signals turned against it.', TIME: 'Exit: the day is ending.' }[why];
    return { state: { ...s, phase: 'EXIT', text, since: i.now, call: done }, closed: done };
  }

  if (s.phase === 'EXIT') {
    if (i.now - prev.since < EXIT_SHOWN_MS) return { state: s, closed: null };
    return wait('Nothing to do.');
  }

  if (i.hm < FIRST_CALL) return wait(`No calls before ${FIRST_CALL}.`);
  if (i.hm >= LAST_CALL) return wait(`No new calls after ${LAST_CALL}.`);

  if (s.phase === 'READY') {
    const p = s.levels!;
    const d = p.long ? 1 : -1;
    if (newCandle) s.against = a.dir === d ? 0 : s.against + 1;
    if ((i.price - p.stop) * d <= 0) return wait('Cancelled: price went past the stop before any entry.');
    if ((i.price - p.t1) * d >= 0) return wait('Cancelled: price reached the target without giving an entry.');
    if (s.against >= AGAINST_CANDLES) return wait(`Cancelled: ${a.why || 'the direction changed.'}`);
    // the trigger: a candle that began after READY comes to the entry and closes back in the call's direction
    if (newCandle && last && last.t >= prev.since - 5 * 60_000) {
      const came = p.long ? last.low <= p.entry * (1 + NEAR) : last.high >= p.entry * (1 - NEAR);
      const back = (last.close - p.entry) * d > 0;
      const worth = (p.t1 - last.close) * d >= (last.close - p.stop) * d;
      if (came && back && worth) {
        const call: Call = { long: p.long, at: i.hm, entry: last.close, stop: p.stop, t1: p.t1 };
        return { state: { ...s, phase: 'ENTER', since: i.now, against: 0, call, levels: { ...p, entry: last.close }, text: `Enter ${p.long ? 'long' : 'short'} near ${f(last.close)}.` }, closed: null };
      }
    }
    return { state: { ...s, text: readyText(p) }, closed: null };
  }

  if (!a.dir) return wait(a.why);
  const p = i.plan;
  if (!p || p.long !== a.dir > 0) return wait(`The checks point ${word(a.dir)} but there is no level to enter from.`);
  if ((i.price - p.stop) * a.dir <= 0) return wait('Price is already past the level’s stop.');
  if ((p.t1 - p.entry) * a.dir < (p.entry - p.stop) * a.dir) return wait('The target is smaller than the stop: not worth taking.');
  return go('READY', readyText(p), { levels: p, against: 0 });
}

const readyText = (p: TradePlan): string =>
  `Wait for price to come to ${f(p.entry)} and a 5-minute candle to close ${p.long ? 'above' : 'below'} it.`;

export interface CallTally { n: number; target: number; stop: number; other: number; sumR: number }
/** the record so far, split at noon */
export function tally(calls: Call[]): { all: CallTally; morning: CallTally; afternoon: CallTally } {
  const sum = (list: Call[]): CallTally => ({
    n: list.length,
    target: list.filter((c) => c.why === 'TARGET').length,
    stop: list.filter((c) => c.why === 'STOP').length,
    other: list.filter((c) => c.why === 'SIGNALS' || c.why === 'TIME').length,
    sumR: Math.round(list.reduce((t, c) => t + (c.r ?? 0), 0) * 100) / 100,
  });
  return { all: sum(calls), morning: sum(calls.filter((c) => c.at < '12:00')), afternoon: sum(calls.filter((c) => c.at >= '12:00')) };
}
