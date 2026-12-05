/**
 * The positional views of an index's stocks counted by index weight: how much of the index leans up or down on the daily chart. Weight that was not
 * scanned is reported, never assumed.
 */
export interface WRow { name: string; weight: number; verdict: string | null; dir: -1 | 0 | 1; conviction: number | null }
export interface WSummary { rows: WRow[]; total: number; scanned: number; bull: number; bear: number; other: number; net: number; label: 'Bullish' | 'Bearish' | 'Mixed' | 'Too little scanned' }

export const dirOf = (verdict: string): -1 | 0 | 1 => (verdict.includes('NO SHORT') || verdict.startsWith('WATCH') || verdict.includes('CAUTION') ? 0 : /BUY|LONG/.test(verdict) ? 1 : /SELL|SHORT/.test(verdict) ? -1 : 0);

export function weighIndex(weights: Record<string, number>, results: { name: string; verdict: string; convictionPct: number | null }[]): WSummary {
  const by = new Map(results.map((r) => [r.name, r]));
  const rows: WRow[] = Object.entries(weights)
    .map(([name, weight]) => {
      const r = by.get(name);
      return { name, weight, verdict: r?.verdict ?? null, dir: r ? dirOf(r.verdict) : (0 as const), conviction: r?.convictionPct ?? null };
    })
    .sort((a, b) => b.weight - a.weight);
  const sum = (f: (r: WRow) => boolean): number => rows.filter(f).reduce((a, r) => a + r.weight, 0);
  const total = sum(() => true);
  const scanned = sum((r) => r.verdict != null);
  // shares are of the scanned weight, so a half-finished scan is not read as bearish or bullish by what is missing
  const share = (w: number): number => (scanned ? (w / scanned) * 100 : 0);
  const bull = share(sum((r) => r.dir > 0));
  const bear = share(sum((r) => r.dir < 0));
  const net = bull - bear;
  const label = !total || scanned / total < 0.6 ? 'Too little scanned' : net >= 30 ? 'Bullish' : net <= -30 ? 'Bearish' : 'Mixed';
  return { rows, total, scanned: total ? (scanned / total) * 100 : 0, bull, bear, other: scanned ? 100 - bull - bear : 0, net, label };
}

export interface TimingRow { label: 'EARLY' | 'MID' | 'LATE' | 'NOT WORKING' | 'NO READ'; up: number; down: number; upWeight: number; downWeight: number }

/** how many of the index's directional stocks are early, mid, late or not working, and their share of the scanned weight */
export function timingBreakdown(s: WSummary, results: { name: string; since?: { label: string } | null }[]): TimingRow[] {
  const by = new Map(results.map((r) => [r.name, r.since?.label?.toUpperCase() ?? '']));
  const scanned = s.rows.filter((r) => r.verdict != null).reduce((a, r) => a + r.weight, 0);
  const labelOf = (name: string): TimingRow['label'] => {
    const l = by.get(name) ?? '';
    return l.startsWith('EARLY') ? 'EARLY' : l.startsWith('MID') ? 'MID' : l.startsWith('LATE') ? 'LATE' : l.startsWith('NOT') ? 'NOT WORKING' : 'NO READ';
  };
  return (['EARLY', 'MID', 'LATE', 'NOT WORKING', 'NO READ'] as const).map((label) => {
    const side = (d: 1 | -1) => s.rows.filter((r) => r.dir === d && labelOf(r.name) === label);
    const w = (d: 1 | -1): number => (scanned ? (side(d).reduce((a, r) => a + r.weight, 0) / scanned) * 100 : 0);
    return { label, up: side(1).length, down: side(-1).length, upWeight: w(1), downWeight: w(-1) };
  });
}

export interface Horizon { sessions: number; like: { n: number; low: number; high: number } | null; any: { low: number; high: number } | null }
export interface IndexVerdict { tone: 'up' | 'dn' | 'flat'; title: string; action: string; reasons: string[] }

/** a side needs this much more weight than the other before it counts (the same line as the Bullish / Bearish label) */
export const NET_NEEDED = 30;
/** this much of the weight flagged topping is enough to say the rise is tiring */
export const TOPPING_WARN = 30;
const MIN_CASES = 8;

/**
 * One plain answer from the weighted views: which side, if any, to look for over the coming days. Rules of thumb, not tested: it sums up the tables, it does
 * not forecast. `horizons` are the index's own history (null while it loads).
 */
export function indexVerdict(s: WSummary, timing: TimingRow[], horizons: Horizon[] | null, below: boolean): IndexVerdict {
  if (s.label === 'Too little scanned') {
    return { tone: 'flat', title: 'No verdict yet', action: 'Scan the missing stocks first.', reasons: [`Only ${Math.round(s.scanned)}% of the index weight is scanned; 60% is needed.`] };
  }
  const dir = s.bull >= s.bear ? 1 : -1;
  const side = dir > 0 ? 'up' : 'down';
  const lead = dir > 0 ? s.bull : s.bear;
  const weightOf = (labels: TimingRow['label'][]): number => timing.filter((t) => labels.includes(t.label)).reduce((a, t) => a + (dir > 0 ? t.upWeight : t.downWeight), 0);
  const fresh = weightOf(['EARLY', 'MID']);
  const late = weightOf(['LATE']);
  const scannedW = s.rows.filter((r) => r.verdict != null).reduce((a, r) => a + r.weight, 0);
  const topping = scannedW ? (s.rows.filter((r) => r.verdict?.includes('NO SHORT')).reduce((a, r) => a + r.weight, 0) / scannedW) * 100 : 0;
  const clear = Math.abs(s.net) >= NET_NEEDED;
  const pc = (n: number): string => `${Math.round(n)}%`;

  const reasons = [
    `Direction: ${pc(s.bull)} of the weight leans up, ${pc(s.bear)} down and ${pc(s.other)} has no direction. ${clear ? `That is a clear ${side} side.` : `A side needs a gap of ${NET_NEEDED} points; it is ${Math.round(Math.abs(s.net))}.`}`,
    lead >= 1 ? `Timing: of the ${pc(lead)} leaning ${side}, ${pc(fresh)} is early or mid and ${pc(late)} is late.` : 'Timing: no stock carries a direction.',
  ];
  if (topping >= 1) reasons.push(`Topping: ${pc(topping)} of the weight is flagged "trim longs, do not short".`);
  if (horizons) {
    const word = below ? 'a bounce' : 'a pullback';
    const odd = horizons.flatMap((h) => {
      if (!h.like || !h.any || h.like.n < MIN_CASES) return [];
      if (h.like.low > h.any.high) return [`${word} came first more often than usual over ${h.sessions} sessions`];
      if (h.like.high < h.any.low) return [`${word} came first less often than usual over ${h.sessions} sessions`];
      return [];
    });
    reasons.push(odd.length ? `History: after days like this, ${odd.join('; ')}.` : 'History: no clear difference between days like this and any other day, so it adds nothing.');
  }

  if (clear && fresh >= late) {
    return dir > 0
      ? { tone: 'up', title: 'Favour longs', action: 'Look for buys on dips. Avoid fresh shorts.', reasons }
      : { tone: 'dn', title: 'Favour shorts', action: 'Look for sells on rallies. Avoid fresh longs.', reasons };
  }
  if (clear) {
    return { tone: 'flat', title: dir > 0 ? 'Up, but late' : 'Down, but late', action: `Hold what is working, with a stop. Do not chase a new ${dir > 0 ? 'long' : 'short'}.`, reasons };
  }
  if (topping >= TOPPING_WARN) {
    return { tone: 'flat', title: 'Rise is tiring: do not add', action: 'Protect or trim longs. No fresh swing long, and no short on this evidence.', reasons };
  }
  return { tone: 'flat', title: 'No swing trade', action: 'Neither side has the weight. Wait.', reasons };
}
