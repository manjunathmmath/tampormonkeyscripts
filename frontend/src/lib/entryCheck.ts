/** The five checks before taking the plan on the chart. A checklist, not a probability. */
export interface CheckIn {
  long: boolean;
  entry: number;
  stop: number;
  t1: number | null;
  price: number;
  /** the consensus call, such as "GO LONG" */
  call: string;
  /** the last finished 5-minute candle */
  candle: { open: number; high: number; low: number; close: number } | null;
  deadZone: boolean;
  /** the market-wide guard (null when it does not apply, as for commodities) */
  guard: boolean | null;
  /** the plan's entry is too far from price to be worth watching */
  tooFar?: boolean;
}
export interface Check { ok: boolean; label: string; text: string }

export const MIN_RATIO = 1.5;
/** how far past the planned entry still counts as "in the zone", as a share of the planned risk */
export const ZONE_SHARE = 0.25;

const f = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(n) < 1000 ? 1 : 0 });

export function entryChecks(i: CheckIn): Check[] {
  const dir = i.long ? 1 : -1;
  const edge = i.entry + dir * Math.abs(i.entry - i.stop) * ZONE_SHARE;
  const inZone = (i.price - edge) * dir <= 0 && (i.price - i.stop) * dir > 0;
  const risk = (i.price - i.stop) * dir;
  const ratio = i.t1 != null && risk > 0 ? ((i.t1 - i.price) * dir) / risk : null;
  const agrees = i.long ? /LONG/.test(i.call) : /SHORT/.test(i.call);
  const c = i.candle;
  const touched = !!c && ((i.long ? c.low : c.high) - edge) * dir <= 0;
  const turned = !!c && (c.close - c.open) * dir > 0 && (c.close - i.stop) * dir > 0;
  return [
    { ok: inZone, label: 'Price in the entry zone', text: inZone ? `At ${f(i.price)}.` : risk <= 0 ? 'Price is beyond the stop: the plan no longer holds.' : `Wait for ${f(edge)} or ${i.long ? 'lower' : 'higher'}.` },
    { ok: ratio != null && ratio >= MIN_RATIO, label: `Gain at least ${MIN_RATIO} × risk`, text: ratio == null ? 'No target, or price is beyond the stop.' : `Entering here: ${Math.max(0, ratio).toFixed(1)} gained for each 1 risked.` },
    { ok: agrees, label: 'Signals still agree', text: i.call ? `The call is ${i.call}.` : 'The call is not read yet.' },
    { ok: touched && turned, label: 'Candle turned back from the zone', text: !c ? 'No finished candle yet.' : touched && turned ? `The last candle reached the zone and closed ${i.long ? 'up' : 'down'}.` : touched ? 'In the zone, but the last candle has not turned yet.' : 'The last candle did not reach the zone.' },
    { ok: !i.deadZone && i.guard !== true, label: 'Market not blocking', text: i.guard ? 'The market guard says no trade.' : i.deadZone ? 'Price is inside the dead zone.' : 'No guard and no dead zone.' },
  ];
}

export function readiness(checks: Check[]): { passed: number; word: 'READY' | 'ALMOST' | 'WAIT' } {
  const passed = checks.filter((c) => c.ok).length;
  return { passed, word: passed === checks.length ? 'READY' : passed === checks.length - 1 ? 'ALMOST' : 'WAIT' };
}

/** target 1 pays less than the stop risks: not worth taking */
export function poorPlan(entry: number, stop: number, t1: number | null): boolean {
  return t1 != null && Math.abs(t1 - entry) < Math.abs(entry - stop);
}

/** why a plan no longer applies at this price, or '' while it still does */
export function planOver(i: { long: boolean; price: number; stop: number; t1: number | null }): string {
  const dir = i.long ? 1 : -1;
  if ((i.price - i.stop) * dir <= 0) return 'Price is past the stop: this plan is finished';
  if (i.t1 != null && (i.price - i.t1) * dir >= 0) return 'Price is past target 1: this plan is finished, do not chase';
  return '';
}

export interface Verdict { tone: 'up' | 'dn' | 'warn'; title: string; text: string }

/** the five checks said in one sentence: enter, wait for a price, or leave it. It follows the app's rules; it is not advice. */
export function entryVerdict(i: CheckIn): Verdict {
  const over = planOver(i);
  if (over) return { tone: 'dn', title: 'NO ENTRY', text: `${over}. Wait for a new plan.` };
  if (i.tooFar) return { tone: 'warn', title: 'TOO FAR, IGNORE FOR NOW', text: `The entry ${f(i.entry)} is a long way from price (${f(i.price)}).` };
  if (poorPlan(i.entry, i.stop, i.t1)) return { tone: 'warn', title: 'SKIP: TARGET TOO SMALL', text: `Target 1 is ${f(Math.abs(i.t1! - i.entry))} away but the stop risks ${f(Math.abs(i.entry - i.stop))}. Leave this plan.` };
  const side = i.long ? 'long' : 'short';
  const [zone, gain, agree, candle, clear] = entryChecks(i) as [Check, Check, Check, Check, Check];
  if (!clear.ok) return { tone: 'dn', title: 'NO ENTRY', text: i.guard ? 'The market guard says no trade.' : 'Price is inside the dead zone: no direction to trade.' };
  if (!agree.ok) return { tone: 'dn', title: 'NO ENTRY', text: `The signals do not support a ${side} now (${i.call || 'no call yet'}).` };
  const dir = i.long ? 1 : -1;
  const edge = i.entry + dir * Math.abs(i.entry - i.stop) * ZONE_SHARE;
  // the price must be in the zone and give enough for the risk: the stricter of the two
  const worth = i.t1 != null ? (i.t1 + MIN_RATIO * i.stop) / (1 + MIN_RATIO) : edge;
  const best = i.long ? Math.min(edge, worth) : Math.max(edge, worth);
  const rest = `stop ${f(i.stop)}${i.t1 != null ? `, target ${f(i.t1)}` : ''}`;
  if (!zone.ok || !gain.ok) return { tone: 'warn', title: `DO NOT ENTER AT ${f(i.price)}`, text: `Wait for ${f(best)} or ${i.long ? 'lower' : 'higher'}; ${rest}.` };
  if (!candle.ok) return { tone: 'warn', title: 'WAIT FOR THE TURN', text: `Price is right. Enter only after a 5-minute candle closes ${i.long ? 'up' : 'down'} from here; ${rest}.` };
  return { tone: 'up', title: `RULES ALLOW A ${side.toUpperCase()} AT ${f(i.price)}`, text: `${rest[0]!.toUpperCase()}${rest.slice(1)}.` };
}

/** fewer past sessions than this say too little, however many starting points they hold */
export const MIN_DAYS = 20;

export interface Odds { n: number; wins: number; losses: number; neither: number; avgR: number }
/** fewer past cases than this say nothing */
export const MIN_CASES = 30;

/** win share of the cases that reached one of the two, and the share needed to break even after costs */
export function oddsNumbers(o: Odds, risk: number, reward: number, cost: number | null): { win: number; need: number; neither: number; net: number } | null {
  const decided = o.wins + o.losses;
  if (o.n < MIN_CASES || !decided) return null;
  const c = cost ?? 0;
  return {
    win: Math.round((o.wins / decided) * 100),
    need: Math.min(100, Math.round(((risk + c) / (risk + reward)) * 100)),
    neither: Math.round((o.neither / o.n) * 100),
    net: Math.round((o.avgR - c / risk) * 100) / 100,
  };
}
