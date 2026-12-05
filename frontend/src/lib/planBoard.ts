/** Ordering and freshness of the Plan board cards. */
export interface CardKey { state: 'plan' | 'waiting' | 'none'; passed: number; away: number; order: number; long: boolean | null; inZone: boolean }

/** plans first (most checks passed, then nearest to the entry), then those still waiting, then those with no plan */
export function sortCards<T extends CardKey>(cards: T[]): T[] {
  const rank = { plan: 0, waiting: 1, none: 2 };
  return [...cards].sort((a, b) => rank[a.state] - rank[b.state] || b.passed - a.passed || (a.state === 'plan' ? a.away - b.away : 0) || a.order - b.order);
}

/** gain to the target for each 1 risked to the stop, entering at `at`; null when there is no trade there */
export function ratioAt(at: number, stop: number, target: number, long: boolean): number | null {
  const dir = long ? 1 : -1;
  const risk = (at - stop) * dir;
  const gain = (target - at) * dir;
  return risk > 0 && gain > 0 ? gain / risk : null;
}

export const FRESH_MS = 12 * 60_000;

/** a read is made again when the day or snapshot changed, or it is old and the market is running (a failed one after a minute) */
export function isStale(r: { at: number; key: string; err: string | null } | undefined, key: string, now: number, open: boolean): boolean {
  if (!r || r.key !== key) return true;
  if (r.err) return now - r.at > 60_000;
  return open && now - r.at > FRESH_MS;
}
