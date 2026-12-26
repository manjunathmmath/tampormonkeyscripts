import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { OiStrikeView, WallInfo } from '../api';
import { strikeStory, type StrikeStory } from '../lib/strikeStory';
import { asOfQuery, dayFor } from '../lib/format';
import { useLive } from '../pages/DashboardPanels';

const num = (v: string | number | null | undefined): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '0').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const short = (n: number): string => {
  const a = Math.abs(n);
  const s = a >= 10000000 ? `${(a / 10000000).toFixed(1)}Cr` : a >= 100000 ? `${(a / 100000).toFixed(1)}L` : a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : String(Math.round(a));
  return `${n < 0 ? '−' : ''}${s}`;
};

/** the whole shown range in one line: what was added to calls and puts since the open, and where the OBV flow sits */
function sum(rows: OiStrikeView[]): string {
  const t = (f: (r: OiStrikeView) => number): number => rows.reduce((a, r) => a + f(r), 0);
  const c = t((r) => num(r.chgCE));
  const p = t((r) => num(r.chgPE));
  const oc = t((r) => num(r.obvCE));
  const op = t((r) => num(r.obvPE));
  const lead = c > p * 1.15 ? 'more call than put build-up: resistance building' : p > c * 1.15 ? 'more put than call build-up: support building' : 'call and put build-up about even';
  const sg = (n: number): string => `${n >= 0 ? '+' : '−'}${short(Math.abs(n))}`;
  return `Shown strikes: OI added calls ${sg(c)} · puts ${sg(p)} (${lead}). OBV calls ${sg(oc)} · puts ${sg(op)}.`;
}

type Walls = { resistance: WallInfo[]; support: WallInfo[] };
interface Mark { strike: number; label: string; side: 'r' | 's'; dashed: boolean }
const wallMarks = (w?: Walls | null): Mark[] => (w ? [
  ...w.resistance.map((x, i): Mark => ({ strike: x.strike, label: `R${i + 1}`, side: 'r', dashed: x.tier === 'secondary' })),
  ...w.support.map((x, i): Mark => ({ strike: x.strike, label: `S${i + 1}`, side: 's', dashed: x.tier === 'secondary' })),
] : []);

/** One panel: a pair of bars per strike (calls red, puts green), up for a gain and down for a fall, with the at-the-money strike shaded and the biggest values labelled. */
function Panel({ title, rows, ce, pe, h, colW, marks }: { marks: Mark[]; title: string; rows: OiStrikeView[]; ce: (r: OiStrikeView) => number; pe: (r: OiStrikeView) => number; h: number; colW: number }) {
  const max = Math.max(...rows.flatMap((r) => [Math.abs(ce(r)), Math.abs(pe(r))]), 1e-9);
  // a top lane for the title and the wall tags, then the plot: the zero line in the middle, a faint guide at half of the biggest bar on each side
  const lane = 32;
  const mid = lane + (h - lane) / 2;
  const room = (h - lane) / 2 - 11;
  const bw = Math.min(17, Math.max(7, colW * 0.22));
  const showAll = colW >= 40;
  return (
    <g>
      {rows.map((r) => r.atm && <rect key={`a-${r.strike}`} x={rows.indexOf(r) * colW + 1} y={lane - 2} width={colW - 2} height={h - lane + 2} className="ob-atm" rx="4" />)}
      <line x1="0" x2={rows.length * colW} y1={mid - room / 2} y2={mid - room / 2} className="ob-guide" />
      <line x1="0" x2={rows.length * colW} y1={mid + room / 2} y2={mid + room / 2} className="ob-guide" />
      {rows.map((r, i) => {
        const x = i * colW;
        const c = ce(r);
        const p = pe(r);
        const hc = (Math.abs(c) / max) * room;
        const hp = (Math.abs(p) / max) * room;
        const cx = x + colW / 2;
        // only the larger bars are labelled, so the numbers never crowd each other
        const lc = showAll && Math.abs(c) >= max * 0.12;
        const lp = showAll && Math.abs(p) >= max * 0.12;
        return (
          <g key={r.strike}>
            <rect x={cx - bw - 1} y={c >= 0 ? mid - hc : mid} width={bw} height={Math.max(1.5, hc)} className={`ob-ce ${c >= 0 ? 'add' : 'cut'}`} rx="2" />
            <rect x={cx + 1} y={p >= 0 ? mid - hp : mid} width={bw} height={Math.max(1.5, hp)} className={`ob-pe ${p >= 0 ? 'add' : 'cut'}`} rx="2" />
            {lc && <text x={cx - bw / 2 - 1} y={c >= 0 ? mid - hc - 3 : mid + hc + 10} textAnchor="middle" className="ob-v ce">{short(c)}</text>}
            {lp && <text x={cx + bw / 2 + 1} y={p >= 0 ? mid - hp - 3 : mid + hp + 10} textAnchor="middle" className="ob-v pe">{short(p)}</text>}
          </g>
        );
      })}
      <line x1="0" x2={rows.length * colW} y1={mid} y2={mid} className="ob-axis" />
      <text x="3" y="27" className="ob-title">{title}</text>
      {rows.map((r, i) => {
        // the walls at this strike (resistance red, support green; dashed line = the second one) as a tag in the top lane, and a dot under the at-the-money strike
        const here = marks.filter((m) => m.strike === num(r.strike));
        const cx = i * colW + colW / 2;
        return (
          <g key={`w-${r.strike}`}>
            {here.map((m, k) => {
              const x = cx + (here.length > 1 ? (k ? 12 : -12) : 0);
              return (
                <g key={m.label} className={`ob-wall ${m.side}`}>
                  <line x1={x} x2={x} y1="15" y2={h - 3} strokeDasharray={m.dashed ? '3 3' : undefined} />
                  <rect x={x - 10} y="2" width="20" height="13" rx="6.5" />
                  <text x={x} y="11.5" textAnchor="middle">{m.label}</text>
                </g>
              );
            })}
            {r.atm && <circle cx={cx} cy={h - 4} r="2.5" className="ob-spot" />}
          </g>
        );
      })}
    </g>
  );
}

const tone = (l: StrikeStory['lean']): string => (l === 'Bullish' ? 'up' : l === 'Bearish' ? 'dn' : 'flat');

/** the column a card belongs to, in window coordinates */
interface ReachItem { price: number; up: boolean; n: number; pct: number | null }
/** loads, for the strikes whose read points through them, how often price travelled that far on past days; renders nothing */
function ReachFetch({ name, prices, onData }: { name: string; prices: number[]; onData: (m: Record<string, ReachItem>) => void }) {
  const { data } = useLive<{ items: ReachItem[] }>(`/reaction/reach?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}&prices=${prices.join(',')}`, 120000);
  useEffect(() => {
    if (data) onData(Object.fromEntries(data.items.map((x) => [String(x.price), x])));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

interface Anchor { strike: string; left: number; right: number; bottom: number }

/** The card floats over the page, beside its column and always inside the window: inside the panel it was cut off. */
function Story({ s, at, pinned, onClose, chance }: { s: StrikeStory; at: Anchor; pinned: boolean; onClose: () => void; chance?: string | null }) {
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
      {chance && <p className="ob-chance">{chance}</p>}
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
export function OiObvBars({ rows, half = 120, walls, name, spot }: { rows: OiStrikeView[]; half?: number; walls?: Walls | null; name?: string; spot?: number | null }) {
  const marks = wallMarks(walls);
  const [reach, setReach] = useState<Record<string, ReachItem>>({});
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
  // on a narrow screen the chart scrolls sideways: open it with the at-the-money strike in the middle
  const wrap = useRef<HTMLDivElement>(null);
  const atm = rows.findIndex((r) => r.atm);
  const atmStrike = rows[atm]?.strike;
  useEffect(() => {
    const el = wrap.current;
    if (el && atm >= 0 && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth * (atm + 0.5)) / rows.length - el.clientWidth / 2;
  }, [w, atmStrike, rows.length]);
  if (!rows.length) return <p className="muted">No option chain rows yet.</p>;
  // never narrower than the strike number under it, or the numbers run into each other
  const minW = Math.max(34, Math.max(...rows.map((r) => r.strike.length)) * 7 + 6);
  const colW = Math.max(minW, Math.min(92, (w || 360) / rows.length));
  const W = rows.length * colW;
  const H = half;
  const height = H * 2 + 44;
  const open = pin ?? over;
  const shown = open?.strike ?? null;
  const at = rows.findIndex((r) => r.strike === shown);
  // a bearish strike below the price may be broken downward, a bullish one above it upward: those are the strikes that get a chance figure
  const leans = rows.map((r) => strikeStory(r, rows).lean);
  const qual = (i: number): boolean => spot != null && spot > 0 && ((leans[i] === 'Bearish' && num(rows[i]!.strike) < spot) || (leans[i] === 'Bullish' && num(rows[i]!.strike) > spot));
  const want = rows.map((_, i) => (qual(i) ? num(rows[i]!.strike) : null)).filter((x): x is number => x != null);
  const chanceFor = (i: number): { pct: number; n: number; up: boolean } | null => {
    const x = qual(i) ? reach[String(num(rows[i]!.strike))] : undefined;
    return x && x.pct != null ? { pct: x.pct, n: x.n, up: x.up } : null;
  };
  return (
    <div className="ob-box" ref={box} onMouseLeave={() => setOver(null)}>
      {name && want.length > 0 && <ReachFetch name={name} prices={want} onData={setReach} />}
      {at >= 0 && open && <Story s={strikeStory(rows[at]!, rows)} at={open} pinned={pin != null} onClose={() => { setPin(null); setOver(null); }} chance={(() => { const c = chanceFor(at); return c ? `Chance price trades ${c.up ? 'up' : 'down'} to ${rows[at]!.strike} today: ${c.pct}%. On ${c.n} past days at this time, that share travelled this far ${c.up ? 'up' : 'down'} before the close. A past frequency, not a forecast.` : null; })()} />}
      <div className="ob-legend" title="Solid bar = built up, faded = reduced, shaded column = at the money. R = resistance wall, S = support wall (dashed = the second one). Point at or tap a strike for what it means."><span><i className="ob-ce" /> Calls</span><span><i className="ob-pe" /> Puts</span><span className="muted">R resistance · S support · tap a strike for its meaning</span></div>
      <div className="ob-wrap" ref={wrap}>
        <svg className="ob" viewBox={`0 0 ${W} ${height}`} width={Math.max(W, w || W)} height={height} role="group" aria-label="Open interest change and OBV by strike">
          <Panel title="OI CHANGE" rows={rows} ce={(r) => num(r.chgCE)} pe={(r) => num(r.chgPE)} h={H} colW={colW} marks={marks} />
          <g transform={`translate(0 ${H + 2})`}>
            <Panel title="OBV" rows={rows} ce={(r) => num(r.obvCE)} pe={(r) => num(r.obvPE)} h={H} colW={colW} marks={marks} />
          </g>
          {rows.map((r, i) => (
            <text key={r.strike} x={i * colW + colW / 2} y={height - 22} textAnchor="middle" className={`ob-k${r.atm ? ' atm' : ''}`}>{r.strike}</text>
          ))}
          {rows.map((r, i) => {
            const c = chanceFor(i);
            return c ? <text key={`ch-${r.strike}`} x={i * colW + colW / 2} y={height - 6} textAnchor="middle" className={`ob-ch ${c.up ? 'up' : 'dn'}`}>{c.up ? '▲' : '▼'} {c.pct}%</text> : null;
          })}
          {rows.map((r, i) => (
            <rect key={`hit-${r.strike}`} className={`ob-hit${shown === r.strike ? ' on' : ''}`} x={i * colW} y="0" width={colW} height={height} tabIndex={0} role="button" aria-label={`Strike ${r.strike}: what it means`}
              onMouseEnter={(e) => setOver(anchor(r.strike, e.currentTarget))} onFocus={(e) => setOver(anchor(r.strike, e.currentTarget))} onBlur={() => setOver(null)}
              onClick={(e) => setPin(pin?.strike === r.strike ? null : anchor(r.strike, e.currentTarget))} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPin(pin?.strike === r.strike ? null : anchor(r.strike, e.currentTarget)); } if (e.key === 'Escape') { setPin(null); setOver(null); } }} />
          ))}
        </svg>
      </div>
      <p className="ob-sum num">{sum(rows)}</p>
    </div>
  );
}
