import { useState } from 'react';
import { Loading, useLive } from '../pages/DashboardPanels';
import { asOfQuery, dayFor, nf, nfi, signed, tone } from '../lib/format';
import type { FutData } from './FutBar';

interface Point { t: string; price: number; oi: number | null; premium: number | null }
interface Flow { name: string; day: string; symbol: string; expiry: string; prevOi: number | null; points: Point[] }

const W = 600;
const H = 54;

function Line({ label, values, fmt, at, base }: { label: string; values: (number | null)[]; fmt: (n: number) => string; at: number; base?: number | null }) {
  const known = values.filter((v): v is number => v != null);
  if (known.length < 2) return null;
  const lo = Math.min(...known, ...(base != null ? [base] : []));
  const hi = Math.max(...known, ...(base != null ? [base] : []));
  const x = (i: number): number => (i / Math.max(1, values.length - 1)) * W;
  const y = (v: number): number => 4 + ((hi - v) / (hi - lo || 1)) * (H - 8);
  const first = known[0]!;
  const now = values[at] ?? known[known.length - 1]!;
  const change = now - first;
  return (
    <div className="ff-row">
      <div className="ff-label"><small>{label}</small><b className="num">{fmt(now)}</b><em className={`num ${tone(change)}`}>{signed(change, Math.abs(change) >= 100 ? 0 : 2)}</em></div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${label} through the day`}>
        {base != null && <line className="base" x1="0" x2={W} y1={y(base)} y2={y(base)} />}
        <polyline points={values.map((v, i) => (v == null ? '' : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ')} />
        <line className="now" x1={x(at)} x2={x(at)} y1="0" y2={H} />
      </svg>
    </div>
  );
}

/** what the stretch from the day's first candle to the chosen one reads as */
function readAt(p: Point[], at: number): string {
  const a = p[0]!;
  const b = p[at]!;
  if (a.oi == null || b.oi == null || !a.oi) return '';
  const dp = ((b.price - a.price) / a.price) * 100;
  const doi = ((b.oi - a.oi) / a.oi) * 100;
  if (Math.abs(dp) < 0.1 || Math.abs(doi) < 0.5) return 'Little change since the first candle.';
  const what = doi > 0 ? (dp > 0 ? 'long build-up' : 'short build-up') : dp > 0 ? 'short covering' : 'long unwinding';
  return `Since the first candle: price ${signed(dp, 2)}%, open interest ${signed(doi, 1)}% — ${what}.`;
}

/** Futures price, open interest and premium through the day, so you see when positions were built or closed. */
export function FutFlow({ name, compact = false }: { name: string; compact?: boolean }) {
  const { data: f, err } = useLive<Flow>(`/insight/futflow?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 120000);
  const [pick, setPick] = useState<number | null>(null);
  if (!f) return <Loading what="the futures candles" err={err} />;
  const n = f.points.length;
  if (n < 2) return <p className="muted">Not enough futures candles for {name} yet.</p>;
  const at = Math.min(pick ?? n - 1, n - 1);
  return (
    <div className={`ff${compact ? ' compact' : ''}`} title={compact ? 'Dashed line: yesterday\'s open interest, or zero premium. Changes are from the first candle. This contract only.' : undefined}>
      <p className="small-note"><b>{f.symbol}</b> · <span className="num">{f.points[at]!.t}</span> · {readAt(f.points, at)}</p>
      <Line label="Future" values={f.points.map((p) => p.price)} fmt={nf} at={at} />
      <Line label="Open interest (lots)" values={f.points.map((p) => p.oi)} fmt={nfi} at={at} base={f.prevOi} />
      <Line label="Premium" values={f.points.map((p) => p.premium)} fmt={nf} at={at} base={0} />
      <input type="range" min={1} max={n - 1} value={at} onChange={(e) => setPick(Number(e.target.value))} aria-label="Time" />
      {!compact && <p className="small-note">The dashed line on open interest is yesterday's close; on premium it is zero. Change figures are from the first candle of the day. This contract only: near expiry, positions move to next month.</p>}
    </div>
  );
}

const pc = (a: number, b: number): number => (a ? ((b - a) / a) * 100 : 0);

/** what a move in price together with a move in open interest means, in plain words */
function build(dp: number, doi: number): { label: string; t: string; means: string } {
  if (Math.abs(dp) < 0.1 || Math.abs(doi) < 0.5) return { label: 'No clear build-up', t: 'flat', means: 'Price and open interest have barely moved, so the futures are not showing new positions being built or closed.' };
  if (doi > 0) return dp > 0
    ? { label: 'Long build-up', t: 'up', means: 'Price is rising while open interest rises: new buyers are adding positions. It supports the move up.' }
    : { label: 'Short build-up', t: 'dn', means: 'Price is falling while open interest rises: new sellers are adding positions. It supports the move down.' };
  return dp > 0
    ? { label: 'Short covering', t: 'up', means: 'Price is rising while open interest falls: sellers are closing their positions. The rise can fade once the covering is done.' }
    : { label: 'Long unwinding', t: 'dn', means: 'Price is falling while open interest falls: buyers are leaving. A weak fall, not fresh selling.' };
}

const Tile = ({ k, v, t, note }: { k: string; v: string; t?: string; note: string }) => (
  <div className="fr-t"><small>{k}</small><b className={`num ${t ?? ''}`}>{v}</b><span>{note}</span></div>
);

/** The futures read in words and numbers: what the positions are doing, then the labelled lines behind it. */
export function FutRead({ name }: { name: string }) {
  const { data: f, err } = useLive<Flow>(`/insight/futflow?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 120000);
  const fut = useLive<FutData>(`/futures?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 120000).data;
  if (!f) return <Loading what="the futures candles" err={err} />;
  const p = f.points;
  if (p.length < 2) return <p className="muted">Not enough futures candles for {name} yet.</p>;
  const a = p[0]!;
  const b = p[p.length - 1]!;
  const w = p[Math.max(0, p.length - 7)]!;
  const hasOi = a.oi != null && b.oi != null && !!a.oi;
  const dp = pc(a.price, b.price);
  const doi = hasOi ? pc(a.oi!, b.oi!) : 0;
  const day = hasOi ? build(dp, doi) : null;
  const dp30 = pc(w.price, b.price);
  const doi30 = w.oi != null && b.oi != null && w.oi ? pc(w.oi, b.oi) : null;
  const now30 = doi30 != null ? build(dp30, doi30) : null;
  const hi = Math.max(...p.map((x) => x.price));
  const lo = Math.min(...p.map((x) => x.price));
  const posn = hi > lo ? ((b.price - lo) / (hi - lo)) * 100 : 50;
  const vw = fut?.vwapPrice ? pc(fut.vwapPrice, b.price) : null;
  const prem = b.premium;
  const premChg = prem != null && a.premium != null ? prem - a.premium : null;
  const vsPrev = b.oi != null && f.prevOi ? pc(f.prevOi, b.oi) : null;
  return (
    <div className="fr">
      {day && <p className={`fr-head ${day.t}`}><b>{day.label}</b> since the first candle: {day.means.charAt(0).toLowerCase() + day.means.slice(1)}</p>}
      <div className="fr-grid">
        <Tile k="Price since the open" v={`${signed(dp, 2)}%`} t={tone(dp)} note={`${nf(a.price)} to ${nf(b.price)}`} />
        <Tile k="Open interest since the open" v={hasOi ? `${signed(doi, 1)}%` : '—'} t={tone(doi)} note={hasOi ? `${signed(b.oi! - a.oi!, 0)} lots; rising means positions are being added` : 'not available'} />
        <Tile k="Open interest vs yesterday" v={vsPrev != null ? `${signed(vsPrev, 1)}%` : '—'} t={vsPrev != null ? tone(vsPrev) : ''} note={f.prevOi ? `yesterday ${nfi(f.prevOi)} lots` : 'no previous close'} />
        <Tile k="Last 30 minutes" v={now30 ? now30.label : '—'} t={now30?.t} note={now30 ? `price ${signed(dp30, 2)}%, open interest ${signed(doi30!, 1)}%` : 'not enough candles'} />
        <Tile k="Price vs average (VWAP)" v={vw != null ? `${vw >= 0 ? 'above' : 'below'} ${Math.abs(vw).toFixed(2)}%` : '—'} t={vw != null ? tone(vw) : ''} note={vw != null ? 'above the day\'s average price: buyers in control; below: sellers' : 'not available'} />
        <Tile k="Premium over spot" v={prem != null ? signed(prem, 2) : '—'} t={prem != null ? tone(prem) : ''} note={premChg != null ? `${signed(premChg, 2)} since the open; a rising premium means buyers are paying up` : 'not available'} />
        <Tile k="Place in the day's range" v={`${Math.round(posn)}%`} note={`low ${nf(lo)} · high ${nf(hi)}; near 0% = at the low, near 100% = at the high`} />
      </div>
      <FutFlow name={name} compact />
    </div>
  );
}
