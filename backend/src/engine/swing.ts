/**
 * Picks swing trades from the positional scan: only STRONG BUY (Stage 2 confirmed, same-day read agrees) and STRONG SELL (Stage 4 mirror).
 * The ranking is a plain rule, not tested: skip the late and poor ones, then prefer conviction, an early move and more reward for the risk.
 */
export const MIN_RR = 1.5;
export const PICKS_PER_SIDE = 5;
export const NEAR_ENTRY = 0.01;

export interface SwingIn {
  name: string;
  verdict: string;
  ltp: number;
  entry?: number | null;
  stop?: number | null;
  target?: number | null;
  riskReward?: number | null;
  convictionPct?: number | null;
  since?: { label: string; days: number } | null;
  extensionNote?: string;
  exitCriteria?: string;
}
export interface SwingSize { qty: number; lots: number | null; lotSize: number | null; risk: number; value: number }
export interface SwingIdea {
  name: string;
  side: 'BUY' | 'SELL';
  ltp: number;
  entry: number | null;
  stop: number | null;
  target: number | null;
  rr: number | null;
  conviction: number | null;
  timing: string;
  days: number | null;
  score: number;
  /** why it is not one of the picks; '' when it could be */
  skip: string;
  pick: boolean;
  action: string;
  size: SwingSize | null;
  exit: string;
}

const f = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: n < 1000 ? 1 : 0 });

function sizeFor(side: 'BUY' | 'SELL', entry: number, stop: number, money: { capital: number; riskAmount: number }, lotSize: number | null): SwingSize | null {
  const per = Math.abs(entry - stop);
  if (!(per > 0) || !(money.riskAmount > 0)) return null;
  // a short carried overnight needs the stock future, so it is sized in whole lots
  if (side === 'SELL') {
    if (!lotSize) return null;
    const lots = Math.floor(money.riskAmount / (per * lotSize));
    return { qty: lots * lotSize, lots, lotSize, risk: Math.round(lots * lotSize * per), value: Math.round(lots * lotSize * entry) };
  }
  const qty = Math.max(0, Math.min(Math.floor(money.riskAmount / per), Math.floor(money.capital / entry)));
  return { qty, lots: null, lotSize: null, risk: Math.round(qty * per), value: Math.round(qty * entry) };
}

export function swingIdeas(rows: readonly SwingIn[], money: { capital: number; riskAmount: number }, lotSize: (name: string) => number | null): SwingIdea[] {
  const out: SwingIdea[] = [];
  for (const r of rows) {
    const side = r.verdict === 'STRONG BUY' ? 'BUY' : r.verdict === 'STRONG SELL' ? 'SELL' : null;
    if (!side) continue;
    const dir = side === 'BUY' ? 1 : -1;
    const entry = r.entry ?? null;
    const stop = r.stop ?? null;
    const target = r.target ?? null;
    const rr = r.riskReward ?? (entry != null && stop != null && target != null && entry !== stop ? Math.abs(target - entry) / Math.abs(entry - stop) : null);
    const timing = r.since?.label ?? 'UNKNOWN';
    let skip = '';
    if (entry == null || stop == null || target == null) skip = 'no entry, stop and target';
    else if ((r.ltp - stop) * dir <= 0) skip = 'price is already past the stop';
    else if ((r.ltp - target) * dir >= 0) skip = 'target already passed';
    else if (/EXTENDED/.test(r.extensionNote ?? '')) skip = 'stretched too far from its 50-day average';
    else if (timing === 'LATE') skip = 'the move is already late';
    else if (timing === 'NOT WORKING') skip = 'the signal has not worked so far';
    else if (rr == null || rr < MIN_RR) skip = `reward is under ${MIN_RR} × the risk`;
    const conviction = r.convictionPct ?? null;
    const score = Math.round((conviction ?? 0) + (timing === 'EARLY' ? 15 : timing === 'MID' ? 5 : 0) + Math.min(rr ?? 0, 3) * 5);
    const size = entry != null && stop != null ? sizeFor(side, entry, stop, money, lotSize(r.name)) : null;
    let action = 'No plan';
    if (entry != null && stop != null) {
      const gap = ((r.ltp - entry) / entry) * dir;
      action = gap <= NEAR_ENTRY ? `${side} now, near ${f(r.ltp)}` : `WAIT: ${side === 'BUY' ? 'buy a dip to' : 'sell a bounce to'} ${f(entry)}`;
    }
    if (!skip && side === 'SELL' && !lotSize(r.name)) skip = 'no futures to sell it with';
    out.push({ name: r.name, side, ltp: r.ltp, entry, stop, target, rr: rr == null ? null : Math.round(rr * 10) / 10, conviction, timing, days: r.since?.days ?? null, score, skip, pick: false, action, size, exit: (r.exitCriteria ?? '').replace(/&times;/g, '×').replace(/&minus;/g, '−') });
  }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  for (const side of ['BUY', 'SELL'] as const) out.filter((i) => i.side === side && !i.skip).slice(0, PICKS_PER_SIDE).forEach((i) => { i.pick = true; });
  return out;
}
