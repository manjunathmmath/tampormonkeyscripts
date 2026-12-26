/** The old screener's detail-card checklists and plain-sentence explanation, worked out from a scanned row. Rules of thumb, not tested. */
import type { PRow } from '../pages/Positional';

export interface Mark { label: string; s: 1 | 0 | -1; why: string }
type Rules = { ok: boolean; rulesPassed?: number; rulesTotal?: number; passes?: boolean };
export type Deep = PRow & {
  primary: { ok?: boolean; dir?: number | null; label: string; tt?: Rules; st?: Rules; stage?: { ok: boolean; stage?: number; label?: string; slopePct?: number; rangePct?: number }; mom?: { ok: boolean; score?: number; annualizedPct?: number; r2?: number; gapFlagged?: boolean } } | null;
  trendScore?: number; breakoutScore?: number; oiScore?: number; curveScore?: number; agree?: boolean; disagree?: boolean;
  stats?: { cur?: { dir: number; len: number } | null } | null;
  token?: number | null;
};

const pc = (x: number): string => `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
export const sideOf = (r: Deep): 1 | -1 | 0 => (((r.primary?.dir ?? 0) > 0 ? 1 : (r.primary?.dir ?? 0) < 0 && r.primary!.dir !== -0.3 ? -1 : 0));

export function agreement(r: Deep, market: { net?: number; buy: number; sell: number; label: string }): { marks: Mark[]; pct: number | null; word: string } {
  const side = sideOf(r);
  const p = r.primary;
  const marks: Mark[] = [];
  const vs = (x: number | null | undefined, dead = 0): 1 | 0 | -1 => (x == null || !Number.isFinite(x) || Math.abs(x) <= dead ? 0 : ((x > 0 ? 1 : -1) * side) as 1 | -1);
  const add = (label: string, s: 1 | 0 | -1, why: string): void => { marks.push({ label, s, why }); };
  if (side) {
    const rules = side > 0 ? p?.tt : p?.st;
    if (rules?.ok && rules.rulesPassed != null) add(`Template ${rules.rulesPassed}/8`, rules.rulesPassed >= 7 ? 1 : rules.rulesPassed >= 5 ? 0 : -1, `${side > 0 ? 'Trend Template (long)' : 'Short Template'}: ${rules.rulesPassed} of 8 rules pass.`);
    const st = p?.stage;
    if (st?.ok) add('Stage', vs(st.stage === 2 ? 1 : st.stage === 4 ? -1 : 0), `Weinstein: ${st.label}.`);
    if (p?.mom?.ok) add('Momentum', p.mom.gapFlagged ? 0 : vs(p.mom.score), `Momentum score ${Math.round(p.mom.score ?? 0)}${p.mom.gapFlagged ? ' (one big gap day distorts it)' : ''}.`);
    add('Daily trend', vs(r.trendScore), `Daily trend: ${r.trendLabel}.`);
    add('Breakout', vs(r.breakoutScore), `Breakout: ${r.breakoutLabel}.`);
    add('Rel. strength', vs(r.relStrength, 1), `20-day strength against NIFTY ${pc(r.relStrength)}.`);
    add('Futures OI', vs(r.oiScore), `Futures OI: ${r.oiLabel}.`);
    add('Curve', vs(r.curveScore), `Futures curve: ${r.curveLabel || 'no data'}.`);
    if (market.label !== 'TOO FEW SIGNALS') add('Market', vs(market.net, 0.15), `This scan leans ${market.label.toLowerCase()} (${market.buy} buy / ${market.sell} sell).`);
  }
  const pct = marks.length ? Math.round((marks.filter((m) => m.s > 0).length / marks.length) * 100) : null;
  return { marks, pct, word: pct == null ? 'No directional view' : pct >= 70 ? 'Favourable' : pct >= 45 ? 'Mixed' : 'Unfavourable' };
}

export function timing(r: Deep): { marks: Mark[]; pct: number | null; word: string } {
  const side = sideOf(r);
  const marks: Mark[] = [];
  const add = (label: string, s: 1 | 0 | -1, why: string): void => { marks.push({ label, s, why }); };
  if (side) {
    if (r.since) add('Swing timing', r.since.label === 'EARLY' ? 1 : r.since.label === 'MID' ? 0 : -1, `The view is ${r.since.label}${r.since.favPct != null ? `: ${pc(r.since.favPct)} in its favour since it began` : ''}.`);
    // the note is written for every row, also when the price is not stretched
    const stretched = /extended/i.test(r.extensionNote ?? '') && !/not extended/i.test(r.extensionNote ?? '');
    add('Extension', stretched ? -1 : 1, stretched ? `Price is stretched: ${r.extensionNote}.` : 'Price is not stretched from its 50-day average.');
    if (r.entry != null && r.stop != null && r.ltp) {
      const dist = Math.abs(r.ltp - r.entry) / (Math.abs(r.entry - r.stop) || 1);
      add('Near entry', dist <= 0.5 ? 1 : dist <= 1.5 ? 0 : -1, `Price is ${dist.toFixed(1)}× the stop distance from the planned entry.`);
    }
    add("Today's tape", r.agree ? 1 : r.disagree ? -1 : 0, r.agree ? "Today's signals agree with the trend." : r.disagree ? "Today's signals disagree with the trend." : "Today's signals are not confirming yet.");
    if (r.convictionPct != null) add('Conviction', r.convictionPct >= 60 ? 1 : r.convictionPct >= 40 ? 0 : -1, `Rule-based conviction is ${r.convictionPct}%.`);
    const cur = r.stats?.cur;
    if (cur?.dir) {
      const withTrend = (cur.dir > 0 ? 1 : -1) === side;
      add('Day streak', withTrend ? 0 : 1, withTrend ? `Price has run ${cur.len} day(s) in the trade direction: wait for a pause.` : `Price is pulling back ${cur.len} day(s) against the trend: better than chasing.`);
    }
  }
  const good = marks.filter((m) => m.s > 0).length;
  const pct = marks.length >= 4 ? Math.round(((good + 0.5 * marks.filter((m) => m.s === 0).length) / marks.length) * 100) : null;
  // the other marks cannot outvote a view that has already run: the row and the Ideas cards say to wait
  if (pct != null && (r.since?.label === 'LATE' || r.since?.label === 'NOT WORKING')) return { marks, pct: Math.min(pct, 45), word: r.since.label === 'LATE' ? 'Late, wait for a pullback' : 'Not working, stay out' };
  return { marks, pct, word: pct == null ? 'Not rated' : pct >= 70 ? 'Good time to enter' : pct >= 50 ? 'Acceptable, enter with care' : pct >= 35 ? 'Wait for a better entry' : 'Poor timing, do not chase' };
}

export function explain(r: Deep): { title: string; text: string }[] {
  const p = r.primary;
  const v = r.verdict;
  const read = !p || p.ok === false
    ? 'Not enough trading history for a trend or stage read, so the verdict rests on today’s signals alone, which is much less reliable.'
    : [`${p.label}.`, p.tt?.ok ? `Long rules passed: ${p.tt.rulesPassed} of ${p.tt.rulesTotal}.` : '', p.st?.ok ? `Short rules passed: ${p.st.rulesPassed} of ${p.st.rulesTotal}.` : '', p.stage?.ok ? `Stage: ${p.stage.label}.` : '', p.mom?.ok ? `Momentum: ${Math.round(p.mom.annualizedPct ?? 0)}% a year, smoothness ${p.mom.r2?.toFixed(2)}.` : ''].filter(Boolean).join(' ');
  const bottom = v.includes('STRONG BUY') ? 'A confirmed uptrend with today supporting it: the screener’s strongest long setup. Two rules agreeing is not a guarantee.'
    : v.includes('STRONG SELL') ? 'A confirmed downtrend with today supporting it: the screener’s strongest short setup. Two rules agreeing is not a guarantee.'
    : v.includes('awaiting overlay') ? 'The trend is confirmed but nothing about today supports acting yet. Wait for a breakout, fresh open interest or a helpful curve.'
    : v.includes('disagrees') ? 'The trend and today pull in opposite directions. Wait for one side to give way.'
    : v.includes('forming') ? 'A trend may be starting but not every rule passes. Any entry here is early and riskier than a confirmed one.'
    : v.includes('basing') ? 'No direction yet. Watch for a breakout into Stage 2 and do not buy in advance of it.'
    : v.includes('topping') ? 'If you hold it, trim or tighten the stop. It is not a short until Stage 4 is confirmed.'
    : 'No clear edge right now.';
  return [
    { title: 'The long-term trend', text: read },
    { title: 'Today’s signals', text: `Trend ${r.trendLabel}, breakout ${r.breakoutLabel}, strength against NIFTY ${pc(r.relStrength)}, futures OI ${r.oiLabel}, curve ${r.curveLabel || 'no data'}. Together ${r.overlayTotal >= 0 ? '+' : ''}${r.overlayTotal.toFixed(1)}.` },
    { title: 'Do they agree?', text: r.agree ? 'Yes, both point the same way.' : r.disagree ? 'No. The long-term trend is kept, but today is working against it.' : 'Partly. The trend is intact but today adds no confirmation.' },
    { title: 'Is it a good time?', text: r.since ? `The view began ${r.since.atLeast ? 'at least ' : ''}${r.since.days} sessions ago and is ${r.since.label}. ${r.since.advice}` : 'No directional view to date.' },
    { title: 'Bottom line', text: bottom },
  ];
}
