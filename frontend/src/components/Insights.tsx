import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Card, Loading, useLive, type Outlook } from '../pages/DashboardPanels';
import { asOfQuery, dayFor, nf, nfi, signed, tone } from '../lib/format';
import { IconButton } from './IconButton';
import { FutFlow } from './FutFlow';
import { movieStory, type MovieStory } from '../lib/movieStory';

const query = (name: string): string => `name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`;
const rupees = (n: number): string => `${n < 0 ? '−' : '+'}₹${nfi(Math.abs(n))}`;
const css = (v: string): string => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

// ───────────────────────── option ticket ─────────────────────────

interface TicketOption {
  strategy: string; label: string; expiry: string; dte: number;
  legs: { type: string; side: string; strike: number; premium: number | null }[];
  estimate: { netAtEntry: number; stop: { pnl: number }; t1: { pnl: number } | null; t2: { pnl: number } | null } | null;
  maxLoss: number | 'unlimited' | null; lotsAtStop: number | null; lotsAtWorst: number | null; note: string | null;
}
interface TicketData { multiplier: number; budget: number | null; spot: number | null; options: TicketOption[]; problems: string[] }

function TicketTable({ name, plan }: { name: string; plan: NonNullable<Outlook['plan']> }) {
  const p = plan as unknown as { long: boolean; entryPx: number; stop: number; t1: { price: number } | null; t2: { price: number } | null };
  const path = `/insight/ticket?${query(name)}&dir=${p.long ? 1 : -1}&entry=${p.entryPx}&stop=${p.stop}${p.t1 ? `&t1=${p.t1.price}` : ''}${p.t2 ? `&t2=${p.t2.price}` : ''}`;
  const { data, err } = useLive<TicketData>(path, 120000);
  if (!data) return <Loading what="the option prices" err={err} />;
  // where price stands against the plan: past the first target or the stop, or still some way from the entry
  const side = p.long ? 1 : -1;
  const px = data.spot;
  const warn = px == null ? null
    : p.t1 && (px - p.t1.price) * side >= 0 ? `Price is already past T1: this entry has been left behind. The figures apply only if price comes back to ${nfi(p.entryPx)}.`
    : (px - p.stop) * side <= 0 ? 'Price is beyond the stop: this plan no longer holds.'
    : Math.abs(px - p.entryPx) / px > 0.0015 ? `Price is ${nfi(Math.abs(px - p.entryPx))} points from the entry. The figures apply only at ${nfi(p.entryPx)}, not at today's premiums.` : null;
  return (
    <>
      {warn && <p className="warn-note small-note" role="status">{warn}</p>}
      {data.options.some((o) => o.dte <= 2) && <p className="warn-note small-note">Expiry is 2 days away or less: time decay is fast and these estimates leave it out.</p>}
      <p className="small-note">
        <b className={p.long ? 'up' : 'dn'}>{p.long ? 'LONG' : 'SHORT'}</b> {name}: entry <b className="num">{nfi(p.entryPx)}</b>, stop <b className="num">{nfi(p.stop)}</b>
        {p.t1 && <>, T1 <b className="num">{nfi(p.t1.price)}</b></>}. Price now <b className="num">{data.spot != null ? nfi(data.spot) : '—'}</b>.
        {data.budget ? <> Risk budget <b className="num">₹{nfi(data.budget)}</b>.</> : ' Set your loss limit in Settings to see lots.'}
      </p>
      <div className="tk-grid">
        {data.options.map((o) => (
          <article key={o.strategy} className="otk">
            <h4>{o.label}<small>{o.expiry} · {o.dte}d</small></h4>
            <ul className="tk-legs num">
              {o.legs.map((l, i) => <li key={i}><b className={l.side === 'BUY' ? 'up' : 'dn'}>{l.side}</b> {nfi(l.strike)} {l.type}<span>{l.premium != null ? nf(l.premium) : '—'}</span></li>)}
            </ul>
            {data.budget != null && o.lotsAtWorst != null && typeof o.maxLoss === 'number' && (o.lotsAtWorst > 0 ? (
              // the size that stays inside the limit even if the whole worst case happens, not the far larger count that trusts the stop
              <div className="sz-buy num">
                <p className="sz-big">{o.legs.length > 1 ? 'Trade' : 'Buy'} {nfi(o.lotsAtWorst)} <small>lot{o.lotsAtWorst > 1 ? 's' : ''}{o.legs.length > 1 ? ' of each leg' : ''}</small></p>
                <p className="small-note">Most you can lose: <b className="dn">₹{nfi(o.lotsAtWorst * o.maxLoss)}</b>{o.estimate && o.estimate.netAtEntry > 0 && <> · premium to pay ₹{nfi(o.lotsAtWorst * o.estimate.netAtEntry * data.multiplier)}</>}</p>
              </div>
            ) : <p className="sz-big"><small className="warn-note">not even 1 lot fits: one can lose ₹{nfi(o.maxLoss)}</small></p>)}
            {o.maxLoss === 'unlimited' && <p className="warn-note small-note">Unlimited loss: no size can promise your limit.</p>}
            {o.estimate ? (
              <dl className="tk-nums num">
                <dt className="sz-per">For 1 lot:</dt><dd />
                <dt>{o.estimate.netAtEntry >= 0 ? 'Pay at entry' : 'Receive at entry'}</dt><dd>₹{nfi(Math.abs(o.estimate.netAtEntry) * data.multiplier)}</dd>
                <dt>At the stop</dt><dd className={tone(o.estimate.stop.pnl)}>{rupees(o.estimate.stop.pnl)}</dd>
                {o.estimate.t1 && <><dt>At T1</dt><dd className={tone(o.estimate.t1.pnl)}>{rupees(o.estimate.t1.pnl)}</dd></>}
                {o.estimate.t2 && <><dt>At T2</dt><dd className={tone(o.estimate.t2.pnl)}>{rupees(o.estimate.t2.pnl)}</dd></>}
                <dt>Worst at expiry, from entry</dt><dd>{o.maxLoss === 'unlimited' ? 'unlimited' : o.maxLoss != null ? `−₹${nfi(o.maxLoss)}` : '—'}</dd>
              </dl>
            ) : <p className="warn-note small-note">{o.note}</p>}
          </article>
        ))}
      </div>
      {data.problems.map((x, i) => <p key={i} className="warn-note small-note">{x}</p>)}
      <p className="small-note">Per lot, estimated: premiums are re-priced at each level with time and volatility held still, so a slow move or falling volatility gives less. No margin, brokerage or slippage. Nothing is ordered.</p>
    </>
  );
}

export function SizeCard({ name }: { name: string }) {
  return <SizePanel key={name} name={name} />;
}

export function TicketPanel({ name }: { name: string }) {
  const { data: o, err } = useLive<Outlook>(`/outlook?${query(name)}`);
  return (
    <Card title="Option ticket">
      {!o ? <Loading what="the plan" err={err} /> : !o.plan ? <p className="muted">No plan for {name} right now, so there is nothing to price. {o.why}</p> : <TicketTable name={name} plan={o.plan} />}
    </Card>
  );
}

// ───────────────────────── position size ─────────────────────────

export interface SizeInfo { name: string; kind: 'index' | 'stock' | 'commodity'; budget: number | null; capital: number | null; futures: { symbol: string; expiry: string; multiplier: number } | null }
export interface Sized { units: number; risk: number; value: number }

/** How many whole units (lots or shares) keep the loss at the stop inside the budget: per unit the loss is the stop distance times the multiplier. */
export function sizeFor(budget: number, entry: number, stop: number, multiplier: number): Sized {
  const per = Math.abs(entry - stop) * multiplier;
  const units = per > 0 ? Math.floor(budget / per) : 0;
  return { units, risk: units * per, value: units * multiplier * entry };
}

type PlanLike = { long: boolean; entryPx: number; stop: number; t1: { price: number } | null; t2: { price: number } | null };

function SizePanel({ name }: { name: string }) {
  const { data: o, err } = useLive<Outlook>(`/outlook?${query(name)}`);
  const { data: s, err: serr } = useLive<SizeInfo>(`/insight/size?${query(name)}`, 600000);
  // your own entry and stop, starting from the plan; applied when the box is left or Enter is pressed
  const [own, setOwn] = useState<{ entry?: number; stop?: number }>({});
  if (!s) return <Loading what="the contract" err={serr} />;
  const plan = (o?.plan ?? null) as unknown as PlanLike | null;
  const entry = own.entry ?? plan?.entryPx;
  const stop = own.stop ?? plan?.stop;
  const ready = entry != null && stop != null && entry !== stop;
  const long = ready ? stop < entry : true;
  const custom = own.entry != null || own.stop != null;
  const target = (p?: { price: number } | null): { price: number } | null => (p && entry != null && (p.price - entry) * (long ? 1 : -1) > 0 ? p : null);
  const used: PlanLike | null = ready ? { long, entryPx: entry, stop, t1: target(plan?.t1), t2: target(plan?.t2) } : null;
  const box = (k: 'entry' | 'stop', label: string, v: number | undefined) => (
    <label>{label}
      <input key={`${name}-${k}-${v ?? ''}`} type="number" inputMode="decimal" step="any" defaultValue={v != null ? Math.round(v * 100) / 100 : ''}
        onBlur={(e) => { const n = Number(e.target.value); if (n > 0 && (v == null || Math.abs(n - v) > 0.005)) setOwn((x) => ({ ...x, [k]: n })); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
  const rows: { label: string; unit: string; z: Sized; note: string }[] = [];
  if (used && s.budget) {
    if (s.futures) rows.push({ label: `Futures (${s.futures.symbol})`, unit: 'lot', z: sizeFor(s.budget, used.entryPx, used.stop, s.futures.multiplier), note: `₹${nfi(s.futures.multiplier)} per 1.00 move per lot` });
    if (s.kind === 'stock') rows.push({ label: 'Shares (cash)', unit: 'share', z: sizeFor(s.budget, used.entryPx, used.stop, 1), note: used.long ? 'delivery or intraday' : 'selling shares you do not own is intraday only' });
  }
  return (
    <Card title="Position size">
      <p className="small-note">{s.budget ? <>Most you will lose on one trade: <b className="num">₹{nfi(s.budget)}</b> (change it in <a href="#/settings">Settings</a>).</> : <>Set <b>Most I can lose on one trade</b> in <a href="#/settings">Settings</a>.</>}</p>
      <div className="sz-in">
        {box('entry', 'Entry', entry)}
        {box('stop', 'Stop', stop)}
        {custom && <button className="btn" onClick={() => setOwn({})}>Use the plan</button>}
      </div>
      {!ready && <p className="muted">{!o ? err ?? 'Loading the plan…' : `No plan for ${name} right now: type an entry and a stop.`}</p>}
      {used && <p className="small-note"><b className={used.long ? 'up' : 'dn'}>{used.long ? 'LONG' : 'SHORT'}</b> {custom ? 'your levels' : 'the plan'}, stop <b className="num">{nf(Math.abs(used.entryPx - used.stop))}</b> points away.</p>}
      {rows.length > 0 && (
        <div className="tk-grid sz">
          {rows.map((r) => (
            <article key={r.label} className="otk">
              <h4>{r.label}</h4>
              <p className="sz-big num">{r.z.units ? <>{nfi(r.z.units)} <small>{r.unit}{r.z.units > 1 ? 's' : ''}</small></> : <small className="warn-note">not even 1 {r.unit} fits</small>}</p>
              {r.z.units > 0 && (
                <dl className="tk-nums num">
                  <dt>Loss at the stop</dt><dd className="dn">−₹{nfi(r.z.risk)}</dd>
                  <dt>If you get out twice as far</dt><dd className="dn">−₹{nfi(r.z.risk * 2)}</dd>
                  <dt>Position value</dt><dd>₹{nfi(r.z.value)}</dd>
                </dl>
              )}
              <p className="small-note">{r.note}</p>
              {s.capital != null && r.z.value > s.capital && <p className="warn-note small-note">The position is {(r.z.value / s.capital).toFixed(1)} times your account capital: check the margin with your broker before relying on this size.</p>}
            </article>
          ))}
        </div>
      )}
      {used && <><h4 className="sz-h">Options</h4><TicketTable key={`${used.entryPx}-${used.stop}`} name={name} plan={used as unknown as NonNullable<Outlook['plan']>} /></>}
      <p className="small-note">The largest size that keeps the loss at the stop inside your limit, not a recommendation to trade that much. It leaves out margin, brokerage, slippage and gaps: price can jump past a stop, most of all overnight and around news.</p>
    </Card>
  );
}

// ───────────────────────── open-interest movie ─────────────────────────

interface Movie { times: string[]; spot: number[]; strikes: number[]; ce: number[][]; pe: number[][]; prevCe: number[]; prevPe: number[]; unit: string; expiry: string }
type Side = 'walls' | 'net' | 'calls' | 'puts';

interface Spot { k: number; i: number; x: number; y: number }

/** the card for a cell of the movie, kept inside the window; it follows the pointer and stays when tapped */
function CellStory({ s, at, unit, pinned, onClose }: { s: MovieStory; at: Spot; unit: string; pinned: boolean; onClose: () => void }) {
  const w = 330;
  const left = Math.max(8, at.x + 16 + w > window.innerWidth ? at.x - w - 16 : at.x + 16);
  const top = Math.max(8, Math.min(at.y - 40, window.innerHeight - 330));
  return createPortal(
    <div className={`ob-story om-story${pinned ? ' pinned' : ''}`} style={{ left, top }} role={pinned ? 'dialog' : 'tooltip'} aria-label={`Strike ${s.strike} at ${s.time}`} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <header><b className="num">{s.strike}</b><small>at {s.time} · price {nf(s.price)}</small>{pinned && <button type="button" className="link-btn" onClick={onClose} aria-label="Close">×</button>}</header>
      <p>{s.summary}</p>
      {s.sides.map((x) => (
        <section key={x.side} className={x.counts ? '' : 'off'}>
          <b><i className={x.side === 'Calls' ? 'ob-ce' : 'ob-pe'} /> {x.side}</b>
          <span className="num">Open interest {nf(x.total)} · today {signed(x.today, 2)} · since {s.recentFrom} {signed(x.recent, 2)}</span>
          <span>{x.text}</span>
        </section>
      ))}
      <small className="muted">In {unit}s. Open interest only: it cannot tell writing from buying (tap the strike in Bars for that). Not a forecast.</small>
    </div>,
    document.body,
  );
}

export function OiMoviePanel({ name, compact = false }: { name: string; compact?: boolean }) {
  const { data: m, err } = useLive<Movie>(`/insight/oimovie?${query(name)}`, 120000);
  const [side, setSide] = useState<Side>('walls');
  const [change, setChange] = useState(true);
  const [pos, setPos] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [over, setOver] = useState<Spot | null>(null);
  const [pin, setPin] = useState<Spot | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(0);
  const n = m?.times.length ?? 0;
  const t = Math.max(0, Math.min(pos ?? n - 1, n - 1));
  useEffect(() => {
    if (!playing || !n) return;
    const id = window.setInterval(() => setPos((p) => { const next = (p ?? -1) + 1; if (next >= n - 1) setPlaying(false); return Math.min(next, n - 1); }), 220);
    return () => window.clearInterval(id);
  }, [playing, n]);
  useEffect(() => {
    const e = cv.current?.parentElement;
    if (!e) return;
    const f = (): void => setW(e.clientWidth);
    f();
    const ro = new ResizeObserver(f);
    ro.observe(e);
    return () => ro.disconnect();
  }, [m]);

  const value = (k: number, i: number, which: 'ce' | 'pe'): number => m![which][k]![i]! - (change ? (which === 'ce' ? m!.prevCe[k]! : m!.prevPe[k]!) : 0);
  // the walls view keeps only the side that can act as a wall at that moment: calls above the price, puts at or below it
  const wallSide = (k: number, i: number): 'ce' | 'pe' => (m!.strikes[k]! > m!.spot[i]! ? 'ce' : 'pe');
  const cell = (k: number, i: number): number => (side === 'walls' ? value(k, i, wallSide(k, i)) : side === 'calls' ? value(k, i, 'ce') : side === 'puts' ? value(k, i, 'pe') : value(k, i, 'pe') - value(k, i, 'ce'));

  useEffect(() => {
    const c = cv.current;
    if (!c || !m || !n || !w) return;
    const rows = m.strikes.length;
    // under a chart the rows are slimmer, so the chart keeps its height
    const rowH = compact ? Math.max(8, Math.min(13, Math.floor(132 / rows))) : 22;
    const H = rows * rowH + 18;
    const left = 58;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = H * dpr;
    c.style.width = `${w}px`;
    c.style.height = `${H}px`;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    const cw = (w - left) / n;
    let max = 1e-9;
    for (let k = 0; k < rows; k++) for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(cell(k, i)));
    const up = css('--up');
    const dn = css('--dn');
    const accent = css('--accent');
    g.font = '600 10px system-ui, sans-serif';
    g.textBaseline = 'middle';
    // strikes from high (top) to low
    for (let k = 0; k < rows; k++) {
      const y = (rows - 1 - k) * rowH;
      g.fillStyle = css('--muted');
      g.fillText(String(m.strikes[k]), 2, y + rowH / 2);
      for (let i = 0; i <= t; i++) {
        const v = cell(k, i);
        // net: green where puts lead (support), red where calls lead; one side: its own colour, grey-blue where it shrank
        const red = side === 'calls' || (side === 'walls' && wallSide(k, i) === 'ce');
        g.fillStyle = side === 'net' ? (v >= 0 ? up : dn) : v < 0 ? accent : red ? dn : up;
        g.globalAlpha = Math.min(1, 0.06 + (Math.abs(v) / max) * 0.9);
        g.fillRect(left + i * cw, y + 1, Math.ceil(cw), rowH - 2);
      }
      g.globalAlpha = 1;
    }
    const mark = pin ?? over;
    if (mark && mark.i <= t && mark.k < rows) {
      g.strokeStyle = accent;
      g.lineWidth = 2;
      g.strokeRect(left + mark.i * cw, (rows - 1 - mark.k) * rowH + 1, Math.max(3, cw), rowH - 2);
    }
    // price, placed between the strikes
    const yOf = (px: number): number => {
      const s = m.strikes;
      let k = 0;
      while (k < s.length - 2 && px > s[k + 1]!) k++;
      const f = (px - s[k]!) / (s[k + 1]! - s[k]! || 1);
      return Math.max(0, Math.min(rows * rowH, (rows - 1 - (k + f)) * rowH + rowH / 2));
    };
    g.strokeStyle = css('--text');
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i <= t; i++) {
      const x = left + (i + 0.5) * cw;
      const y = yOf(m.spot[i]!);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    g.fillStyle = css('--muted');
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - left) / 52))));
    for (let i = 0; i < n; i += every) g.fillText(m.times[i]!, left + i * cw, rows * rowH + 10);
  });

  // which strike and time the pointer is on (the same layout as the drawing above)
  const cellAt = (e: { clientX: number; clientY: number }): Spot | null => {
    const c = cv.current;
    if (!c || !m || !n) return null;
    const b = c.getBoundingClientRect();
    const rows = m.strikes.length;
    const rowH = (b.height - 18) / rows;
    const i = Math.floor((e.clientX - b.left - 58) / ((b.width - 58) / n));
    const k = rows - 1 - Math.floor((e.clientY - b.top) / rowH);
    return i >= 0 && i <= t && k >= 0 && k < rows ? { i, k, x: e.clientX, y: e.clientY } : null;
  };
  if (!m) return <Loading what="the option chain" err={err} />;
  if (!n || m.strikes.length < 2) return <p className="muted">No candles to play for {name} yet.</p>;
  const mag = Math.max(1e-9, ...m.strikes.flatMap((_, k) => [Math.abs(value(k, t, 'ce')), Math.abs(value(k, t, 'pe'))]));
  return (
    <>
      <div className="om-bar">
        <div className="seg" role="group" aria-label="Side">
          {(['walls', 'net', 'calls', 'puts'] as Side[]).map((s) => <button key={s} className={side === s ? 'on' : ''} onClick={() => setSide(s)}>{s === 'walls' ? 'Walls' : s === 'net' ? 'Puts − calls' : s}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Measure">
          <button className={change ? 'on' : ''} onClick={() => setChange(true)}>Change today</button>
          <button className={!change ? 'on' : ''} onClick={() => setChange(false)}>Total</button>
        </div>
        {!compact && <span className="muted">{m.expiry} · open interest in {m.unit}s</span>}
      </div>
      <div className="om-canvas" onMouseMove={(e) => setOver(cellAt(e))} onMouseLeave={() => setOver(null)}><canvas ref={cv} aria-label="Open interest by strike through the day, with the price line. Point at or tap a cell for what it means." onClick={(e) => { const c = cellAt(e); setPin(pin && c && pin.i === c.i && pin.k === c.k ? null : c); }} /></div>
      {(() => { const at = pin ?? over; return at && at.i <= t && at.k < m.strikes.length ? <CellStory s={movieStory(m, at.k, at.i)} at={at} unit={m.unit} pinned={!!pin} onClose={() => { setPin(null); setOver(null); }} /> : null; })()}
      <div className="om-slide">
        <IconButton icon={playing ? 'stop' : 'play'} label={playing ? 'Stop' : 'Play the day'} onClick={() => { if (!playing && t >= n - 1) setPos(0); setPlaying(!playing); }} />
        <input type="range" min={0} max={n - 1} value={t} onChange={(e) => { setPlaying(false); setPos(Number(e.target.value)); }} aria-label="Time" />
        <b className="num">{m.times[t]}</b>
        <span className="num">{nf(m.spot[t]!)}</span>
      </div>
      {!compact && (
      <ul className="om-bars num" aria-label={`Strikes at ${m.times[t]}`}>
        {m.strikes.map((_, i) => m.strikes.length - 1 - i).map((k) => (
          <li key={m.strikes[k]} className={side === 'walls' ? `only-${wallSide(k, t)}` : ''}>
            <span className="om-ce"><em>{nf(value(k, t, 'ce'))}</em><i style={{ width: `${(Math.abs(value(k, t, 'ce')) / mag) * 100}%` }} className={value(k, t, 'ce') < 0 ? 'neg' : ''} /></span>
            <b>{m.strikes[k]}</b>
            <span className="om-pe"><i style={{ width: `${(Math.abs(value(k, t, 'pe')) / mag) * 100}%` }} className={value(k, t, 'pe') < 0 ? 'neg' : ''} /><em>{nf(value(k, t, 'pe'))}</em></span>
          </li>
        ))}
      </ul>
      )}
      {!compact && side === 'walls' && <p className="small-note"><b>Walls:</b> red = calls above the price (possible resistance), green = puts below it (possible support), blue = that open interest fell. The side that is in the money is hidden.</p>}
      {!compact && <p className="small-note">Calls on the left, puts on the right at the time shown; hollow bars are open interest that fell. A strong colour means a large gap between puts and calls there (or a large figure, on calls or puts alone). Read put support only below the price line and call resistance only above it: on the other side those options are in the money. It shows positions, not what price will do. Only strikes near today's price are loaded.</p>}
    </>
  );
}

// ───────────────────────── days like today ─────────────────────────

interface Stats { n: number; up: number; down: number; median: number; best: number; worst: number }
interface Like {
  why?: string; at: string; from: string; scanned: number;
  today: { gap: number; move: number; range: number; path: [string, number][] };
  matches: { day: string; gap: number; move: number; after: number; path: [string, number][] }[];
  similar: Stats | null; all: Stats | null;
}

function PathChart({ d }: { d: Like }) {
  const lines = [...d.matches.map((m) => m.path), d.today.path];
  const times = [...new Set(lines.flatMap((p) => p.map((x) => x[0])))].sort();
  const vals = lines.flatMap((p) => p.map((x) => x[1]));
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const W = 600;
  const H = 240;
  const x = (t: string): number => (times.indexOf(t) / Math.max(1, times.length - 1)) * (W - 46) + 40;
  const y = (v: number): number => 8 + ((hi - v) / (hi - lo || 1)) * (H - 28);
  const poly = (p: [string, number][]): string => p.map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="like-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Percent from the open: today against similar past days">
      <line x1="40" x2={W - 6} y1={y(0)} y2={y(0)} className="axis" />
      <line x1={x(d.at)} x2={x(d.at)} y1="4" y2={H - 18} className="now" />
      {[hi, 0, lo].map((v, i) => <text key={i} x="2" y={y(v) + 3}>{signed(v, 1)}%</text>)}
      {[times[0], d.at, times[times.length - 1]].map((t, i) => <text key={i} x={x(t!)} y={H - 4} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>{t}</text>)}
      {d.matches.map((m) => <polyline key={m.day} points={poly(m.path)} className={m.after > 0 ? 'm up' : 'm dn'}><title>{m.day}: {signed(m.after, 2)}% after {d.at}</title></polyline>)}
      <polyline points={poly(d.today.path)} className="today" />
    </svg>
  );
}

function LikePanel({ name }: { name: string }) {
  const { data: d, err } = useLive<Like>(`/insight/similar?${query(name)}`, 300000);
  if (!d) return <Loading what="a year of candles (the first time takes a while)" err={err} />;
  if (d.why) return <p className="muted">{d.why}</p>;
  const row = (label: string, s: Stats | null) => (
    <tr><th>{label}</th><td>{s?.n ?? 0}</td><td>{s ? `${Math.round((s.up / s.n) * 100)}%` : '—'}</td><td className={tone(s?.median)}>{s ? `${signed(s.median, 2)}%` : '—'}</td><td>{s ? `${signed(s.worst, 2)}% to ${signed(s.best, 2)}%` : '—'}</td></tr>
  );
  return (
    <>
      <p className="small-note">Today up to <b>{d.at}</b>: opening gap <b className="num">{signed(d.today.gap, 2)}%</b>, move since the open <b className="num">{signed(d.today.move, 2)}%</b>, range <b className="num">{d.today.range.toFixed(2)}%</b>. Compared with {d.scanned} days since {d.from}.</p>
      <PathChart d={d} />
      <div className="like-scroll">
        <table className="like-table num">
          <thead><tr><th>From {d.at} to the close</th><th>Days</th><th>Closed higher</th><th>Middle move</th><th>Range of moves</th></tr></thead>
          <tbody>{row('Days like today', d.similar)}{row('All days', d.all)}</tbody>
        </table>
      </div>
      {(d.similar?.n ?? 0) < 8 && <p className="warn-note small-note">Only {d.similar?.n ?? 0} similar days: too few to read anything into.</p>}
      <ul className="like-days num">{d.matches.map((m) => <li key={m.day}>{m.day}<span className={tone(m.after)}>{signed(m.after, 2)}%</span></li>)}</ul>
      <p className="small-note">Dark line: today. Thin lines: the similar days, green if they closed above where they stood at {d.at}. Only if "days like today" differs a lot from "all days", on enough days, is there anything to notice. It is not a forecast.</p>
    </>
  );
}

// ───────────────────────── move markers ─────────────────────────

export interface Marker { t: string; price: number; kind: string; dir: number; tag: string; text: string }

/** What a marker means, in plain words: its name and the usual reading. Rules of thumb, not tested. */
export function markerMeaning(m: Marker): { name: string; reading: string } {
  const up = m.dir > 0;
  switch (m.kind) {
    case 'average': return { name: up ? 'Day average taken back' : 'Day average lost', reading: up ? 'Buyers are regaining the day.' : 'Sellers are taking over.' };
    case 'opening': return { name: up ? 'Opening range broken upward' : 'Opening range broken downward', reading: 'First close beyond the first candle. Price can come straight back.' };
    case 'level': return { name: up ? 'Closed above ASO' : 'Closed below BSO', reading: up ? 'Strength past the upper 9:15 level.' : 'Weakness past the lower 9:15 level.' };
    case 'squeeze': return { name: up ? 'Short covering' : 'Long unwinding', reading: up ? 'Shorts are buying back: fast, but it can fade once they are out.' : 'Buyers are leaving: the fall comes from positions being closed.' };
    case 'news': return { name: 'High-impact news', reading: 'Check the headline before trusting the move.' };
    default:
      if (m.tag.endsWith('×')) return { name: up ? 'Call wall crossed' : 'Put wall broken', reading: up ? 'Price closed above the biggest call strike: resistance crossed, call sellers may have to exit.' : 'Price closed below the biggest put strike: support lost.' };
      return m.tag === 'CW'
        ? { name: 'Call wall moved', reading: up ? 'The ceiling moved higher.' : 'The ceiling moved lower: call writers are pressing closer.' }
        : { name: 'Put wall moved', reading: up ? 'The floor moved higher.' : 'The floor slipped lower.' };
  }
}

export function MarkerNote({ m }: { m: Marker }) {
  const x = markerMeaning(m);
  return (
    <span>
      <b><i className={`mtag ${m.dir > 0 ? 'up' : m.dir < 0 ? 'dn' : ''}`}>{m.tag}</i> {x.name} · {m.t}</b>
      <span>{m.text}</span>
      <small>{x.reading}</small>
    </span>
  );
}

export function MovesList({ markers, missing }: { markers: Marker[]; missing: string[] }) {
  return (
    <>
      {!markers.length && <p className="muted">Nothing has changed enough to mark yet.</p>}
      <ol className="moves">
        {[...markers].reverse().map((m, i) => (
          <li key={i}><b className="num">{m.t}</b><i className={`mtag ${m.dir > 0 ? 'up' : m.dir < 0 ? 'dn' : ''}`}>{m.tag}</i><span><b>{markerMeaning(m).name}.</b> {m.text} <em className="muted">{markerMeaning(m).reading}</em></span></li>
        ))}
      </ol>
      {missing.length > 0 && <p className="warn-note small-note">Not checked this time: {missing.join(', ')}.</p>}
    </>
  );
}

function MovesPanel({ name }: { name: string }) {
  const { data, err } = useLive<{ markers: Marker[]; missing: string[] }>(`/insight/markers?${query(name)}`, 120000);
  return data ? <MovesList markers={data.markers} missing={data.missing} /> : <Loading what="today's changes" err={err} />;
}

// ───────────────────────── the window that holds them ─────────────────────────

const TABS = [['size', 'Position size'], ['futures', 'Futures'], ['ticket', 'Option ticket'], ['movie', 'OI movie'], ['like', 'Days like today'], ['moves', 'What changed']] as const;
export type InsightTab = (typeof TABS)[number][0];

export function InsightModal({ name, start, onClose }: { name: string; start?: InsightTab; onClose: () => void }) {
  const [tab, setTab] = useState<InsightTab>(start ?? 'ticket');
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return createPortal(
    <div className="ins-shade" onClick={onClose}>
      <div className="ins" role="dialog" aria-modal="true" aria-label={`${name} insights`} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <header><h2>{name}</h2><IconButton icon="close" label="Close (Esc)" onClick={onClose} /></header>
        <div className="chips" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`chip sm ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="ins-body">
          {tab === 'size' && <SizePanel name={name} />}
          {tab === 'futures' && <FutFlow name={name} />}
          {tab === 'ticket' && <TicketPanel name={name} />}
          {tab === 'movie' && <OiMoviePanel name={name} />}
          {tab === 'like' && <LikePanel name={name} />}
          {tab === 'moves' && <MovesPanel name={name} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
