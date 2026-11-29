import { useState } from 'react';
import { Loading, useLive } from '../pages/DashboardPanels';
import { asOfQuery, dayFor, nf, nfi, signed, tone } from '../lib/format';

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
