import { useState } from 'react';
import type { OiAnalysis } from '../api';
import { useAnswer } from '../lib/entryStore';
import { asOfQuery, dayFor, isMcxName } from '../lib/format';
import { Loading, q, useLive } from '../pages/DashboardPanels';
import { FutBar, type FutData } from './FutBar';
import { FutFlow } from './FutFlow';
import { OiMoviePanel } from './Insights';
import { OiObvBars } from './OiObvBars';

/** The five entry checks of the chart, listed. */
export function EntryTab({ name, brief = false }: { name: string; brief?: boolean }) {
  const a = useAnswer(name);
  if (!a) return <p className="muted">No plan on this chart to check.</p>;
  if (brief) {
    return (
      <>
        <div className={`dk-verdict ${a.tone}`}><b>{a.title}</b><span>{a.text}</span></div>
        <ul className="dk-checks">{a.checks.map((c) => <li key={c.label} title={c.text}><span>{c.label}</span><b className={c.ok ? 'up' : 'dn'}>{c.ok ? '✓' : '✗'}</b>{!c.ok && <small>{c.text}</small>}</li>)}</ul>
      </>
    );
  }
  return (
    <>
      <p className={`ts-answer ${a.tone}`}><b>{a.title}.</b> {a.text}</p>
      <ul className="ec-checks">{a.checks.map((c) => <li key={c.label}><b className={c.ok ? 'up' : 'dn'}>{c.ok ? '✓' : '✗'}</b> <b>{c.label}.</b> {c.text}</li>)}</ul>
    </>
  );
}

/** Open interest by strike for the selected chart: the bars, or how they changed through the day. */
export function OiTab({ name }: { name: string }) {
  const [movie, setMovie] = useState(false);
  const { data: oi, err } = useLive<OiAnalysis>(`/oi?${q(name)}`, 120000);
  return (
    <>
      <div className="seg" role="group" aria-label="Open interest view">
        <button type="button" className={movie ? '' : 'on'} onClick={() => setMovie(false)}>Bars</button>
        <button type="button" className={movie ? 'on' : ''} onClick={() => setMovie(true)}>OI movie</button>
      </div>
      {movie ? <OiMoviePanel key={name} name={name} compact /> : oi ? <><p className="small-note muted">Expiry {oi.expiry}</p><div className="dt-scroll"><OiObvBars rows={oi.rows} walls={oi.walls} half={60} /></div></> : <Loading what="the option chain" err={err} />}
    </>
  );
}

/** The futures of the selected chart: today's figures and the candle-by-candle read. */
export function FutTab({ name }: { name: string }) {
  const { data: f } = useLive<FutData>(`/futures?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 120000);
  return (
    <>
      {f?.quote && <FutBar f={f} spot={null} commodity={isMcxName(name)} />}
      <FutFlow key={name} name={name} compact />
    </>
  );
}
