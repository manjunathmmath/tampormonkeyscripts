/**
 * What happened to each probable-trade plan the recorder saw, counted from the 5-minute candles that came after it was first saved (nothing earlier).
 * A plan can only be entered until a different plan replaces it; once entered it is followed to the day's end. Stop wins when a candle touches both.
 * Results are in R (multiples of the risk), before costs.
 */
export interface SeenPlan { t: string; long: boolean; forced: boolean; rank: number; entry: number; stop: number; t1: number | null; atLevel: boolean; since: number | null }
export interface Bar { t: string; h: number; l: number; c: number }
export type Outcome = 'not reached' | 'target' | 'stopped' | 'open';
export interface Trade { day: string; name: string; t: string; long: boolean; forced: boolean; rank: number; entry: number; stop: number; t1: number | null; outcome: Outcome; r: number | null }
export interface Tally { plans: number; entered: number; target: number; stopped: number; open: number; avgR: number | null; totalR: number }

const keyOf = (p: SeenPlan): string => `${p.long}|${p.forced}|${p.since ?? `${p.entry}|${p.stop}`}|${p.since != null ? Math.round(p.stop) : ''}`;

export function scoreDay(day: string, name: string, seen: SeenPlan[], bars: Bar[], dayOver: boolean): Trade[] {
  const distinct: SeenPlan[] = [];
  for (const p of [...seen].sort((a, b) => a.t.localeCompare(b.t))) if (!distinct.length || keyOf(distinct[distinct.length - 1]!) !== keyOf(p)) distinct.push(p);
  return distinct.map((p, i) => {
    const until = distinct[i + 1]?.t ?? '24:00';
    const dir = p.long ? 1 : -1;
    const risk = Math.abs(p.entry - p.stop);
    let entered = false;
    let outcome: Outcome = 'not reached';
    let r: number | null = null;
    let last = p.entry;
    for (const b of bars.filter((x) => x.t >= p.t)) {
      let first = false;
      if (!entered) {
        if (b.t >= until) break;
        if (!(p.atLevel || (p.long ? b.l <= p.entry : b.h >= p.entry))) continue;
        entered = first = true;
        outcome = 'open';
      }
      last = b.c;
      if (p.long ? b.l <= p.stop : b.h >= p.stop) { outcome = 'stopped'; r = -1; break; }
      // on the candle that entered, the order of entry and target is unknown, so the target does not count there
      if (!first && p.t1 != null && (p.long ? b.h >= p.t1 : b.l <= p.t1)) { outcome = 'target'; r = risk > 0 ? Math.abs(p.t1 - p.entry) / risk : null; break; }
    }
    if (outcome === 'open' && dayOver && risk > 0) r = ((last - p.entry) * dir) / risk;
    return { day, name, t: p.t, long: p.long, forced: p.forced, rank: p.rank, entry: p.entry, stop: p.stop, t1: p.t1, outcome, r };
  });
}

export function tally(trades: Trade[]): Tally {
  const count = (o: Outcome): number => trades.filter((x) => x.outcome === o).length;
  const rs = trades.map((x) => x.r).filter((x): x is number => x != null);
  const totalR = rs.reduce((a, b) => a + b, 0);
  const round = (x: number): number => Math.round(x * 100) / 100;
  return { plans: trades.length, entered: trades.length - count('not reached'), target: count('target'), stopped: count('stopped'), open: count('open'), avgR: rs.length ? round(totalR / rs.length) : null, totalR: round(totalR) };
}
