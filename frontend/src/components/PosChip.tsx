import { useRef, useState } from 'react';
import { useLive } from '../pages/DashboardPanels';
import { nf } from '../lib/format';

interface Tpl { ok: boolean; passes?: boolean; rulesPassed?: number; rulesTotal?: number; rsPct?: number | null; pctOffHigh52?: number; pctOffLow52?: number }
export interface Row {
  name: string; verdict: string; convictionPct: number | null; ltp: number;
  entry: number | null; stop: number | null; target: number | null; riskReward: number | null; tradeable: boolean;
  pctChg20: number; trendLabel: string; breakoutLabel: string; relStrength: number; oiLabel: string; curveLabel: string; overlayTotal: number; overlayVerdict?: string;
  agree?: boolean; disagree?: boolean;
  primary: { label: string; dir?: number | null; tt?: Tpl; st?: Tpl; stage?: { ok: boolean; stage?: number; label?: string; confirmed?: boolean; slopePct?: number }; mom?: { ok: boolean; annualizedPct?: number; r2?: number; gapFlagged?: boolean } } | null;
  since: { label: string; days: number; startDate?: string; favPct: number | null; moveAtr?: number | null; advice: string; atLeast?: boolean } | null;
  est?: { runs?: { n: number; tooFew: boolean; median: number | null; min: number | null; max: number | null; remainMedian?: number | null } } | null;
  extensionNote?: string; exitCriteria?: string; levelsSource?: string; at?: number;
}
interface Pos { rows?: Row[]; day?: string; asOf?: string | null }

export const posTone = (r: Row): string => (/caution|NOT WORKING/i.test(r.verdict) || r.since?.label === 'NOT WORKING' ? 'warn' : /BUY|LONG/.test(r.verdict) ? 'up' : /SELL|SHORT/.test(r.verdict) ? 'dn' : 'flat');
const pct = (n: number | null | undefined, d = 1): string => (n == null ? '—' : `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(d)}%`);

/** Everything the swing screener read about one name: the hover card of the chart header and the opened row of the screener. */
export function PosDetails({ r, day, asOf }: { r: Row; day?: string; asOf?: string | null }) {
  const p = r.primary;
  const stage = p?.stage;
  return (
    <>
      <dl>
        {p && <><dt>Primary read</dt><dd>{p.label}</dd></>}
        {stage?.ok && <><dt>Weinstein stage</dt><dd>Stage {stage.stage}{stage.confirmed ? ' (confirmed)' : ' (forming)'} · {stage.label}{stage.slopePct != null ? ` · 150-day average ${pct(stage.slopePct)} over 25 sessions` : ''}</dd></>}
        {p?.tt?.ok && <><dt>Trend Template (long)</dt><dd>{p.tt.rulesPassed}/{p.tt.rulesTotal} rules{p.tt.passes ? ' · passes' : ' · not passing'}{p.tt.pctOffHigh52 != null ? ` · ${pct(-Math.abs(p.tt.pctOffHigh52))} off the 52-week high` : ''}{p.tt.rsPct != null ? ` · strength rank ${Math.round(p.tt.rsPct)}` : ''}</dd></>}
        {p?.st?.ok && <><dt>Short Template</dt><dd>{p.st.rulesPassed}/{p.st.rulesTotal} rules{p.st.passes ? ' · passes' : ' · not passing'}</dd></>}
        {p?.mom?.ok && <><dt>Momentum (Clenow)</dt><dd>{pct(p.mom.annualizedPct, 0)} a year · R² {p.mom.r2?.toFixed(2)}{p.mom.gapFlagged ? ' · a big gap in the window' : ''}</dd></>}
        <dt>Today's overlay</dt><dd>{(r.trendLabel ?? '').toLowerCase()} · breakout {(r.breakoutLabel ?? '').toLowerCase()} · futures OI {(r.oiLabel ?? '').toLowerCase()} · curve {(r.curveLabel ?? '').toLowerCase()} · overlay {r.overlayTotal >= 0 ? '+' : ''}{r.overlayTotal.toFixed(1)}{r.disagree ? ' · disagrees with the primary view (caution)' : r.agree ? ' · agrees with the primary view' : ''}</dd>
        <dt>20-day move</dt><dd>{pct(r.pctChg20)} · strength vs NIFTY {r.relStrength == null ? '—' : `${r.relStrength >= 0 ? '+' : ''}${r.relStrength.toFixed(1)}`}</dd>
        {r.since && <><dt>Timing</dt><dd><b>{r.since.label}</b> · view began {r.since.startDate ?? '—'} ({r.since.atLeast ? 'at least ' : ''}{r.since.days} sessions ago){r.since.favPct != null ? ` · moved ${pct(r.since.favPct)} in its favour` : ''}{r.since.moveAtr != null ? ` (${r.since.moveAtr.toFixed(1)} ATR)` : ''}<br /><small>{r.since.advice}</small></dd></>}
        {r.est?.runs && !r.est.runs.tooFew && r.est.runs.median != null && <><dt>Past runs of this view</dt><dd>typical {r.est.runs.median} sessions ({r.est.runs.min}–{r.est.runs.max}, {r.est.runs.n} runs){r.est.runs.remainMedian != null ? ` · about ${r.est.runs.remainMedian} more at the median` : ''}</dd></>}
        {r.entry != null && <><dt>Plan</dt><dd>entry {nf(r.entry)} · stop {r.stop != null ? nf(r.stop) : '—'} · target {r.target != null ? nf(r.target) : '—'}{r.riskReward != null ? ` · reward : risk ${r.riskReward.toFixed(1)} : 1` : ''}{r.levelsSource ? ` · ${r.levelsSource}` : ''}</dd></>}
        {r.extensionNote && <><dt>Extension</dt><dd>{r.extensionNote}</dd></>}
        {r.exitCriteria && <><dt>Exit when</dt><dd>{r.exitCriteria.replace(/&times;/g, '×').replace(/&minus;/g, '−')}</dd></>}
      </dl>
      <small>{r.tradeable ? 'Passes the screener\'s tradeable test. ' : 'Not tradeable by the screener\'s rule. '}Conviction counts how many of the scanner's own checks line up; it is not a tested probability. Scan day {day ?? '—'}{asOf ? ` at ${asOf}` : ''}.</small>
    </>
  );
}

/** What the swing screener says about this name, as one chip in the chart header; hovering (or tapping) it opens the whole read. */
export function PosChip({ name }: { name: string }) {
  const pos = useLive<Pos>('/positional', 120000).data;
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(true);
  const box = useRef<HTMLSpanElement>(null);
  if (!pos) return null;
  const r = pos.rows?.find((x) => x.name === name);
  const place = (): void => { const b = box.current?.getBoundingClientRect(); if (b) setLeft(b.left + 380 < window.innerWidth); };
  if (!r) {
    return (
      <span className="pos-chip flat" ref={box} onMouseEnter={place} tabIndex={0} aria-label={`${name}: not in the last swing scan`}>
        swing: not scanned
        <span className="pos-pop" style={left ? undefined : { left: 'auto', right: 0 }}><b>{name}: not in the last swing scan{pos.day ? ` (${pos.day})` : ''}.</b><small>Run the scan on the Positional screen and it will appear here.</small></span>
      </span>
    );
  }
  const t = posTone(r);
  return (
    <span className={`pos-chip ${t}${open ? ' open' : ''}`} ref={box} onMouseEnter={place} onClick={() => setOpen((v) => !v)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v); } }} tabIndex={0} role="button" aria-expanded={open} aria-label={`Swing view of ${name}: ${r.verdict}`}>
      <b>Swing</b> {r.verdict}{r.convictionPct != null ? ` · ${r.convictionPct}%` : ''}{r.since ? ` · ${(r.since.label ?? '').toLowerCase()}` : ''}
      <span className="pos-pop" style={left ? undefined : { left: 'auto', right: 0 }} role="tooltip" onClick={(e) => e.stopPropagation()}>
        <b className="pos-h">{name}: swing view (daily candles)</b>
        <span className="pos-v">{r.verdict}{r.convictionPct != null ? ` · conviction ${r.convictionPct}%` : ''}</span>
        <PosDetails r={r} day={pos.day} asOf={pos.asOf} />
      </span>
    </span>
  );
}
