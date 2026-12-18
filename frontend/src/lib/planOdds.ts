import { MIN_CASES, MIN_DAYS } from './entryCheck';

export interface Count { n: number; wins: number; losses: number; neither: number; avgR: number }
export interface OddsReply { ok?: boolean; why?: string; days: number; costPoints: number | null; plan?: { t1: Count; t2: Count | null } }

/** what goes on each plan line, from past cases with the same distances; null when there is too little to count */
export interface PlanOdds { entry: string; stop: number; t1: number; t2: number | null; n: number }

/** why there is no figure on the plan lines, in a few words; '' when there is one */
export function oddsWhy(o: OddsReply | null | undefined, err: string | null | undefined): string {
  if (err) return 'server error';
  if (!o) return 'loading';
  if (!o.plan) return o.why ?? (o.ok === false ? 'no price history' : 'no target');
  if (o.days < MIN_DAYS) return `only ${o.days} past days`;
  if (o.plan.t1.n < MIN_CASES) return 'too few past cases';
  return '';
}

export function planOdds(o: OddsReply | null | undefined, risk: number): PlanOdds | null {
  const p = o?.plan;
  if (!o || !p || o.days < MIN_DAYS || p.t1.n < MIN_CASES || !(risk > 0)) return null;
  const pct = (x: number, n: number): number => Math.round((x / n) * 100);
  const net = p.t1.avgR - (o.costPoints ?? 0) / risk;
  return {
    // "good" means these distances made money on average in the past, after a rough cost
    // ...but a far target behind a close stop can average well while losing most of the time: a long shot, not good odds
    entry: net > 0.05 ? (pct(p.t1.wins, p.t1.n) < 30 ? 'LONG SHOT' : 'GOOD') : net < -0.05 ? 'WEAK' : 'EVEN',
    stop: pct(p.t1.losses, p.t1.n),
    t1: pct(p.t1.wins, p.t1.n),
    t2: p.t2 && p.t2.n >= MIN_CASES ? pct(p.t2.wins, p.t2.n) : null,
    n: p.t1.n,
  };
}
