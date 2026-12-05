import { useEffect } from 'react';
import { api } from '../api';
import { Loading, useLive } from '../pages/DashboardPanels';
import type { PRow } from '../pages/Positional';
import { dayFor, nf, signed, tone } from '../lib/format';
import { indexVerdict, timingBreakdown, type WSummary } from '../lib/weighted';

interface Odds { n: number; reversed: number; continued: number; neither: number; low: number; high: number }
interface OddsData { why?: string; asOf: string; close: number; side: 'above' | 'below'; vs200Pct: number; move20: number; atr: number; similar: string; horizons: { sessions: number; like: Odds | null; any: Odds | null; read: string }[] }
interface Logged { day: string; index: string; bull: number; bear: number; close: number | null; after5: number | null; after10: number | null; lateUp: number; lateDown: number }

/** Timing of the index's stocks by weight, and how often the index itself reversed or carried on from days like this. */
export function IndexReport({ index, summary, rows, day }: { index: string; summary: WSummary; rows: PRow[]; day: string | undefined }) {
  const t = timingBreakdown(summary, rows);
  const { data: o, err } = useLive<OddsData>(`/insight/indexodds?name=${encodeURIComponent(index)}&day=${dayFor(index)}`, 3600000);
  const find = (label: string): { up: number; down: number } => { const x = t.find((y) => y.label === label); return { up: x?.upWeight ?? 0, down: x?.downWeight ?? 0 }; };
  // the reading is logged once enough of the index is scanned, so it can be checked against what happened later
  useEffect(() => {
    if (!day || summary.scanned < 60) return;
    const early = find('EARLY');
    const late = find('LATE');
    void api('/insight/breadthlog', { method: 'POST', body: { day, index, bull: Math.round(summary.bull), bear: Math.round(summary.bear), scanned: Math.round(summary.scanned), earlyUp: Math.round(early.up), earlyDown: Math.round(early.down), lateUp: Math.round(late.up), lateDown: Math.round(late.down) } }).catch(() => undefined);
  }, [day, index, Math.round(summary.bull), Math.round(summary.bear), Math.round(summary.scanned)]); // eslint-disable-line react-hooks/exhaustive-deps
  const below = o?.side === 'below';
  const v = indexVerdict(summary, t, o && !o.why ? o.horizons : null, below);
  return (
    <>
      <div className={`wp-verdict ${v.tone}`}>
        <small>Verdict for the coming days (a rule of thumb, not tested)</small>
        <b>{v.title}</b>
        <p>{v.action}</p>
        <ul className="num">{v.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
      </div>
      <details className="why">
      <summary>The numbers behind it</summary>
      <h4 className="wp-h">Where the stocks are in their move</h4>
      <div className="rp-scroll">
        <table className="rp-table num">
          <thead><tr><th>Timing</th><th>Up: stocks</th><th>Up: weight</th><th>Down: stocks</th><th>Down: weight</th></tr></thead>
          <tbody>{t.map((x) => <tr key={x.label}><td><b>{x.label}</b></td><td className="up">{x.up}</td><td className="up">{x.upWeight.toFixed(0)}%</td><td className="dn">{x.down}</td><td className="dn">{x.downWeight.toFixed(0)}%</td></tr>)}</tbody>
        </table>
      </div>
      <p className="small-note">Early: most of the planned move ahead. Late: much of it travelled, so a pause or pullback is more of a worry (not measured). Not working: price is behind where the view began.</p>
      <h4 className="wp-h">The index: reversal or more of the same?</h4>
      {!o ? <Loading what="the history" err={err} /> : o.why ? <p className="muted">{o.why}</p> : (
        <>
          <p className="small-note num">At the close of {o.asOf}: <b>{nf(o.close)}</b>, <b className={below ? 'dn' : 'up'}>{Math.abs(o.vs200Pct)}% {o.side}</b> its 200-day average. 20-session move {signed(o.move20, 1)} daily ranges. Similar days are those when {o.similar}.</p>
          <div className="rp-scroll">
            <table className="rp-table num">
              <thead><tr><th>Next</th><th>Days</th><th>Cases</th><th>{below ? 'Bounce first' : 'Pullback first'}</th><th>{below ? 'More downside first' : 'More upside first'}</th><th>Neither</th></tr></thead>
              <tbody>
                {o.horizons.flatMap((h) => [['Similar', h.like], ['All', h.any]].map(([label, x]) => {
                  const v = x as Odds | null;
                  return (
                    <tr key={`${h.sessions}-${label as string}`} className={label === 'All' ? 'wp-all' : ''}>
                      <td>{h.sessions} sessions</td><td>{label as string}</td><td>{v?.n ?? 0}</td>
                      <td><b>{v ? `${v.reversed}%` : '—'}</b>{v && <small className="muted"> ({v.low}–{v.high})</small>}</td>
                      <td>{v ? `${v.continued}%` : '—'}</td><td>{v ? `${v.neither}%` : '—'}</td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
          {o.horizons.map((h) => <p key={h.sessions} className="small-note"><b>{h.sessions} sessions:</b> {h.read}</p>)}
          <p className="small-note">"First" means price moved one average daily range ({nf(o.atr)} points) that way before moving as far the other way. These are past frequencies, not a forecast.</p>
        </>
      )}
      </details>
    </>
  );
}

/** What was read on past days, and what the index did afterwards. */
export function BreadthLog() {
  const { data } = useLive<{ rows: Logged[] }>(`/insight/breadthlog?day=${dayFor('NIFTY 50')}`, 600000);
  const rows = data?.rows ?? [];
  if (!rows.length) return <p className="small-note">Nothing logged yet. Each scan that covers at least 60% of an index is saved here and checked 5 and 10 sessions later.</p>;
  return (
    <details className="why">
      <summary>Did the readings work? ({rows.length} logged)</summary>
      <div className="rp-scroll">
        <table className="rp-table num">
          <thead><tr><th>Day</th><th>Index</th><th>Weight up</th><th>Weight down</th><th>Close</th><th>5 later</th><th>10 later</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={`${r.day}${r.index}`}><td>{r.day}</td><td>{r.index}</td><td className="up">{r.bull}%</td><td className="dn">{r.bear}%</td><td>{r.close != null ? nf(r.close) : '—'}</td><td className={tone(r.after5)}>{r.after5 != null ? `${signed(r.after5)}%` : 'waiting'}</td><td className={tone(r.after10)}>{r.after10 != null ? `${signed(r.after10)}%` : 'waiting'}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="small-note">Days close together share most of their later sessions, so even dozens of rows are only a few independent tests.</p>
    </details>
  );
}
