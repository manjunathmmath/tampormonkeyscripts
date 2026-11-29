import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { OiStrikeView } from '../api';
import { strikeStory, type StrikeStory } from '../lib/strikeStory';

const num = (v: string | number | null | undefined): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '0').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const short = (n: number): string => {
  const a = Math.abs(n);
  const s = a >= 10000000 ? `${(a / 10000000).toFixed(1)}Cr` : a >= 100000 ? `${(a / 100000).toFixed(1)}L` : a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : String(Math.round(a));
  return `${n < 0 ? '−' : ''}${s}`;
};

/** One panel: a pair of bars per strike (calls red, puts green), up for a gain and down for a fall, with the at-the-money strike shaded and the biggest values labelled. */
function Panel({ title, rows, ce, pe, h, colW }: { title: string; rows: OiStrikeView[]; ce: (r: OiStrikeView) => number; pe: (r: OiStrikeView) => number; h: number; colW: number }) {
  const max = Math.max(...rows.flatMap((r) => [Math.abs(ce(r)), Math.abs(pe(r))]), 1e-9);
  const mid = h / 2 + 4;
  const room = h / 2 - 14;
  const bw = Math.min(26, Math.max(7, colW * 0.34));
  const label = colW >= 40;
  return (
    <g>
      {rows.map((r, i) => {
        const x = i * colW;
        const c = ce(r);
        const p = pe(r);
        const hc = (Math.abs(c) / max) * room;
        const hp = (Math.abs(p) / max) * room;
        const cx = x + colW / 2;
        return (
          <g key={r.strike}>
            {r.atm && <rect x={x + 1} y="14" width={colW - 2} height={h - 14} className="ob-atm" rx="3" />}
            <rect x={cx - bw - 1} y={c >= 0 ? mid - hc : mid} width={bw} height={Math.max(1.5, hc)} className="ob-ce" opacity={c >= 0 ? 1 : 0.5} rx="1.5">
            </rect>
            <rect x={cx + 1} y={p >= 0 ? mid - hp : mid} width={bw} height={Math.max(1.5, hp)} className="ob-pe" opacity={p >= 0 ? 1 : 0.5} rx="1.5">
            </rect>
            {label && hc > 14 && <text x={cx - bw / 2 - 1} y={c >= 0 ? mid - hc - 2 : mid + hc + 9} textAnchor="middle" className="ob-v ce">{short(c)}</text>}
            {label && hp > 14 && <text x={cx + bw / 2 + 1} y={p >= 0 ? mid - hp - 2 : mid + hp + 9} textAnchor="middle" className="ob-v pe">{short(p)}</text>}
          </g>
        );
      })}
      <line x1="0" x2={rows.length * colW} y1={mid} y2={mid} className="ob-axis" />
      <text x={rows.length * colW - 2} y="10" textAnchor="end" className="ob-title">{title}</text>
    </g>
  );
}

const tone = (l: StrikeStory['lean']): string => (l === 'Bullish' ? 'up' : l === 'Bearish' ? 'dn' : 'flat');

/** the column a card belongs to, in window coordinates */
interface Anchor { strike: string; left: number; right: number; bottom: number }

/** The card floats over the page, beside its column and always inside the window: inside the panel it was cut off. */
function Story({ s, at, pinned, onClose }: { s: StrikeStory; at: Anchor; pinned: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const e = ref.current;
    if (!e) return;
    const w = e.offsetWidth;
    const h = e.offsetHeight;
    const beside = at.right + 8 + w <= window.innerWidth - 8 ? at.right + 8 : at.left - 8 - w;
    const left = Math.max(8, Math.min(beside, window.innerWidth - w - 8));
    const top = Math.max(8, Math.min(at.bottom - h, window.innerHeight - h - 8));
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  });
  return createPortal(
    <div ref={ref} className={`ob-story${pinned ? ' pinned' : ''}`} style={pos ?? { left: 0, top: 0, visibility: 'hidden' }} role={pinned ? 'dialog' : 'tooltip'} aria-label={`Strike ${s.strike}`} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <header><b className="num">{s.strike}</b><span className={`call ${tone(s.lean)}`}>{s.lean}</span><small>{s.where}</small>{pinned && <button type="button" className="link-btn" onClick={onClose} aria-label="Close">×</button>}</header>
      <p>{s.summary}</p>
      {s.sides.map((x) => (
        <section key={x.side}>
          <b><i className={x.side === 'Calls' ? 'ob-ce' : 'ob-pe'} /> {x.side}: <span className={x.lean > 0 ? 'up' : x.lean < 0 ? 'dn' : ''}>{x.action}</span></b>
          <span>{x.facts}</span>
          <span>{x.meaning}</span>
          {x.weak.length > 0 && <small className="warn-note">Weak: {x.weak.join('; ')}.</small>}
        </section>
      ))}
      {s.notes.map((n, i) => <small key={i}>{n}</small>)}
      <small className="muted">Inferred from open interest and volume flow since the open; it cannot show who started a trade, and it is not a forecast.</small>
    </div>,
    document.body,
  );
}

/**
 * The strike-by-strike OI change and OBV flow as vertical bars, one column per strike around the money (the userscript's OI / OBV matrix):
 * calls red, puts green, solid for a build-up and faded for a reduction, the at-the-money strike shaded. It stretches to the width of its box.
 */
export function OiObvBars({ rows, half = 120 }: { rows: OiStrikeView[]; half?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  // the strike under the pointer, and the one kept open by a click or tap
  const [over, setOver] = useState<Anchor | null>(null);
  const [pin, setPin] = useState<Anchor | null>(null);
  const anchor = (strike: string, el: Element): Anchor => {
    const b = el.getBoundingClientRect();
    return { strike, left: b.left, right: b.right, bottom: b.bottom };
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const f = (): void => setW(el.clientWidth);
    f();
    const ro = new ResizeObserver(f);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!rows.length) return <p className="muted">No option chain rows yet.</p>;
  const colW = Math.max(34, Math.min(92, (w || 360) / rows.length));
  const W = rows.length * colW;
  const H = half;
  const open = pin ?? over;
  const shown = open?.strike ?? null;
  const at = rows.findIndex((r) => r.strike === shown);
  return (
    <div className="ob-box" ref={box} onMouseLeave={() => setOver(null)}>
      {at >= 0 && open && <Story s={strikeStory(rows[at]!, rows)} at={open} pinned={pin != null} onClose={() => { setPin(null); setOver(null); }} />}
      <div className="ob-legend"><span><i className="ob-ce" /> Calls</span><span><i className="ob-pe" /> Puts</span><span className="muted">solid = built up · faded = reduced · shaded = at the money · point at or tap a strike for what it means</span></div>
      <div className="ob-wrap">
        <svg className="ob" viewBox={`0 0 ${W} ${H * 2 + 26}`} width={Math.max(W, w || W)} height={H * 2 + 26} role="group" aria-label="Open interest change and OBV by strike">
          <Panel title="OI CHANGE" rows={rows} ce={(r) => num(r.chgCE)} pe={(r) => num(r.chgPE)} h={H} colW={colW} />
          <g transform={`translate(0 ${H + 2})`}>
            <Panel title="OBV" rows={rows} ce={(r) => num(r.obvCE)} pe={(r) => num(r.obvPE)} h={H} colW={colW} />
          </g>
          {rows.map((r, i) => (
            <text key={r.strike} x={i * colW + colW / 2} y={H * 2 + 20} textAnchor="middle" className={`ob-k${r.atm ? ' atm' : ''}`}>{r.strike}</text>
          ))}
          {rows.map((r, i) => (
            <rect key={`hit-${r.strike}`} className={`ob-hit${shown === r.strike ? ' on' : ''}`} x={i * colW} y="0" width={colW} height={H * 2 + 26} tabIndex={0} role="button" aria-label={`Strike ${r.strike}: what it means`}
              onMouseEnter={(e) => setOver(anchor(r.strike, e.currentTarget))} onFocus={(e) => setOver(anchor(r.strike, e.currentTarget))} onBlur={() => setOver(null)}
              onClick={(e) => setPin(pin?.strike === r.strike ? null : anchor(r.strike, e.currentTarget))} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPin(pin?.strike === r.strike ? null : anchor(r.strike, e.currentTarget)); } if (e.key === 'Escape') { setPin(null); setOver(null); } }} />
          ))}
        </svg>
      </div>
    </div>
  );
}
