export type Lean = -1 | 0 | 1;
export interface Read { name: string; weight: number | null; score: number | null; changePct: number | null }

/** the option-flow score in a word: the same ±2 for every name */
export const leanOf = (score: number | null): Lean => (score == null ? 0 : score >= 2 ? 1 : score <= -2 ? -1 : 0);

/** which way a group leans: by index weight where there is one, else one vote each. A side needs to lead the other by a fifth of what was read. */
export function groupRead(reads: Read[]) {
  const by: Record<Lean, number> = { [-1]: 0, 0: 0, 1: 0 };
  const count: Record<Lean, number> = { [-1]: 0, 0: 0, 1: 0 };
  let impact: number | null = null;
  let read = 0;
  for (const r of reads) {
    if (r.score == null) continue;
    read += 1;
    const l = leanOf(r.score);
    by[l] += r.weight ?? 1;
    count[l] += 1;
    if (r.weight != null && r.changePct != null) impact = (impact ?? 0) + (r.weight * r.changePct) / 100;
  }
  const total = by[-1] + by[0] + by[1];
  const net = total ? (by[1] - by[-1]) / total : 0;
  const lean: Lean = net >= 0.2 ? 1 : net <= -0.2 ? -1 : 0;
  return { by, count, total, lean, read, impact };
}

export interface FlowRow { chgCE: string; chgPE: string; obvCE: number | null; obvPE: number | null }
/** Calls against puts over the strikes shown: where open interest was added, and which way the volume flow (OBV) points.
 *  Puts added more than calls reads as support (bullish). Calls bought and puts sold reads bullish; the opposite bearish. */
export function flowOf(rows: FlowRow[]) {
  const n = (v: string | number | null): number => (typeof v === 'number' ? v : parseFloat(String(v ?? '0').replace(/,/g, '')) || 0);
  let callOi = 0, putOi = 0, callObv = 0, putObv = 0;
  for (const r of rows) {
    callOi += n(r.chgCE);
    putOi += n(r.chgPE);
    callObv += n(r.obvCE);
    putObv += n(r.obvPE);
  }
  const pull = (bull: number, bear: number): number => {
    const all = Math.abs(bull) + Math.abs(bear);
    return all ? (bull - bear) / all : 0;
  };
  const word = (x: number): Lean => (x >= 0.15 ? 1 : x <= -0.15 ? -1 : 0);
  const oi = pull(Math.max(0, putOi), Math.max(0, callOi));
  const obv = pull(callObv, putObv);
  return { callOi, putOi, callObv, putObv, oi, obv, oiLean: word(oi), obvLean: word(obv) };
}

/** what happened, in one sentence: where the new positions went, and which side's options gained volume */
export function flowWords(oi: Lean, obv: Lean): string {
  const a = oi > 0 ? 'More new puts than calls' : oi < 0 ? 'More new calls than puts' : 'New calls and puts about equal';
  const b = obv > 0 ? 'calls in demand' : obv < 0 ? 'puts in demand' : 'demand even';
  return `${a}; ${b}`;
}

/** strikes lined up around the at-the-money one (lowest first), so different names can be read column by column */
export interface Slot { strike: string; chgCE: number; chgPE: number; obvCE: number; obvPE: number }
export const SPAN = 3;
export function aroundAtm(rows: (FlowRow & { strike: string; atm: boolean })[]): (Slot | null)[] {
  const n = (v: string | number | null): number => (typeof v === 'number' ? v : parseFloat(String(v ?? '0').replace(/,/g, '')) || 0);
  const sorted = [...rows].sort((a, b) => n(a.strike) - n(b.strike));
  const at = sorted.findIndex((r) => r.atm);
  return Array.from({ length: SPAN * 2 + 1 }, (_, i) => {
    const r = at < 0 ? undefined : sorted[at + i - SPAN];
    return r ? { strike: r.strike, chgCE: n(r.chgCE), chgPE: n(r.chgPE), obvCE: n(r.obvCE), obvPE: n(r.obvPE) } : null;
  });
}
