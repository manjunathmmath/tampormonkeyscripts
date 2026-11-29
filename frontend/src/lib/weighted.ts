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
