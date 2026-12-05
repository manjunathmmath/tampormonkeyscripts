/**
 * The three-index rule: enter only when NIFTY 50, BANK NIFTY and SENSEX call the same side and the traded one is in its entry zone; leave at once on its own
 * stop, at its target, or when two of the three turn against it. A second exit (all three against) is followed on paper beside it, to compare the two.
 * A turn against means the opposite call: a "wait" is not a turn.
 */
import type { Candle } from '../kite/client.js';

export const NAMES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
/** how far past the planned entry still counts as in the zone, as a share of the planned risk */
export const ZONE_SHARE = 0.25;
export const CLOSE_AT = '15:25';

export interface IndexState {
  name: string;
  call: string;
  dir: -1 | 0 | 1;
  price: number | null;
  /** the plan, only when it points the same way as the call */
  plan: { entry: number; stop: number; t1: number | null } | null;
  inZone: boolean;
}

export interface Exit { at: string; price: number; why: 'STOP' | 'TARGET' | 'TWO AGAINST' | 'ALL AGAINST' | 'DAY END'; r: number }
export interface Signal {
  day: string;
  name: string;
  dir: 1 | -1;
  at: string;
  price: number;
  stop: number;
  t1: number | null;
  exit2: Exit | null;
  exit3: Exit | null;
}

export const dirOfCall = (call: string): -1 | 0 | 1 => (/GO LONG/.test(call) ? 1 : /GO SHORT/.test(call) ? -1 : 0);

export function indexState(name: string, call: string, price: number | null, plan: { long: boolean; entry: number; stop: number; t1: number | null } | null): IndexState {
  const dir = dirOfCall(call);
  const p = plan && dir !== 0 && plan.long === dir > 0 ? { entry: plan.entry, stop: plan.stop, t1: plan.t1 } : null;
  let inZone = false;
  if (p && price != null) {
    const edge = p.entry + dir * Math.abs(p.entry - p.stop) * ZONE_SHARE;
    inZone = (price - edge) * dir <= 0 && (price - p.stop) * dir > 0;
  }
  return { name, call, dir, price, plan: p, inZone };
}

/** the side all three agree on, 0 when they do not */
export const agreed = (s: IndexState[]): -1 | 0 | 1 => (s.length === NAMES.length && s[0]!.dir !== 0 && s.every((x) => x.dir === s[0]!.dir) ? s[0]!.dir : 0);
export const against = (s: IndexState[], dir: 1 | -1): number => s.filter((x) => x.dir === -dir).length;

/** what each index may do now */
export function entryAdvice(s: IndexState[], guard: boolean): { name: string; enter: boolean; why: string }[] {
  const side = agreed(s);
  return s.map((x) => {
    const why = guard ? 'the market guard says no trade'
      : !side ? 'the three do not agree'
        : !x.plan ? 'no plan for it yet'
          : !x.inZone ? 'price is not in its entry zone'
            : '';
    return { name: x.name, enter: !why, why };
  });
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** stop or target reached in the candles after the signal (the stop counts first inside one candle) */
function levelHit(sig: Signal, after: Candle[]): { at: string; price: number; why: 'STOP' | 'TARGET' } | null {
  const long = sig.dir > 0;
  for (const k of after) {
    const at = String(k[0]).slice(11, 16);
    if (long ? k[3] <= sig.stop : k[2] >= sig.stop) return { at, price: sig.stop, why: 'STOP' };
    if (sig.t1 != null && (long ? k[2] >= sig.t1 : k[3] <= sig.t1)) return { at, price: sig.t1, why: 'TARGET' };
  }
  return null;
}

/** close whichever of the two paper exits is due; `candles` are today's of the traded index */
export function follow(sig: Signal, states: IndexState[], candles: Candle[], time: string): Signal {
  if (sig.exit2 && sig.exit3) return sig;
  const self = states.find((x) => x.name === sig.name);
  // the candle the signal was made in is left out: part of it happened before
  const hit = levelHit(sig, candles.filter((k) => String(k[0]).slice(11, 16) > sig.at));
  const n = against(states, sig.dir);
  const risk = Math.abs(sig.price - sig.stop) || 1;
  const make = (price: number, at: string, why: Exit['why']): Exit => ({ at, price, why, r: r2(((price - sig.price) * sig.dir) / risk) });
  const decide = (need: number, why: Exit['why']): Exit | null => {
    if (hit) return make(hit.price, hit.at, hit.why);
    if (self?.price == null) return null;
    if (n >= need) return make(self.price, time, why);
    return time >= CLOSE_AT ? make(self.price, time, 'DAY END') : null;
  };
  return { ...sig, exit2: sig.exit2 ?? decide(2, 'TWO AGAINST'), exit3: sig.exit3 ?? decide(3, 'ALL AGAINST') };
}

export interface RuleSummary { trades: number; wins: number; totalR: number; avgR: number }
export function summarise(list: Signal[]): { two: RuleSummary; three: RuleSummary } {
  // only signals where both exits are finished, so the two rules are compared on the same trades
  const both = list.filter((s) => s.exit2 && s.exit3);
  const one = (get: (s: Signal) => Exit): RuleSummary => {
    const done = both.map(get);
    const total = done.reduce((a, x) => a + x.r, 0);
    return { trades: done.length, wins: done.filter((x) => x.r > 0).length, totalR: r2(total), avgR: done.length ? r2(total / done.length) : 0 };
  };
  return { two: one((s) => s.exit2!), three: one((s) => s.exit3!) };
}
