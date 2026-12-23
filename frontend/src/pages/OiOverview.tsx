import { useEffect, useMemo, useState } from 'react';
import { api, type OiAnalysis } from '../api';
import { OiObvBars } from '../components/OiObvBars';
import { nf, signed, tone } from '../lib/format';
import { useRefresh } from '../lib/refresh';
import { q, useLive } from './DashboardPanels';
import { flowOf, groupRead, leanOf, type Lean, type Read } from '../lib/oiGroup';

const INDICES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
const MCX = ['CRUDEOILM', 'GOLDM', 'SILVERM'];
type Weights = Record<string, number>;
const WORD: Record<Lean, string> = { 1: 'Bullish', [-1]: 'Bearish', 0: 'Flat' } as Record<Lean, string>;
const cls = (l: Lean): string => (l > 0 ? 'up' : l < 0 ? 'dn' : 'flat');

/** every name's option chain, read four at a time and again every five minutes or after a refresh */
function useChains(names: string[]): { data: Record<string, OiAnalysis>; failed: Record<string, string> } {
  const [data, setData] = useState<Record<string, OiAnalysis>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  const { lastAt } = useRefresh();
  const key = names.join('|');
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') setTick((v) => v + 1); }, 300000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    let on = true;
    const todo = key ? key.split('|') : [];
    let i = 0;
    const worker = async (): Promise<void> => {
      while (on && i < todo.length) {
        const n = todo[i++]!;
        try {
          const o = await api<OiAnalysis>(`/oi?${q(n)}&strikes=3`);
          if (on) setData((d) => ({ ...d, [n]: o }));
        } catch (e) {
          if (on) setFailed((f) => ({ ...f, [n]: e instanceof Error ? e.message : String(e) }));
        }
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]);
    return () => { on = false; };
  }, [key, tick, lastAt]);
  return { data, failed };
}

const readOf = (name: string, o: OiAnalysis | undefined, weight: number | null): Read => ({ name, weight, score: o ? o.oiScore : null, changePct: o?.changePct ?? null });

function Summary({ title, reads }: { title: string; reads: Read[] }) {
  const g = groupRead(reads);
  const share = (l: Lean): number => (g.total ? Math.round((g.by[l] / g.total) * 100) : 0);
  return (
    <a className={`card ov-sum ${cls(g.lean)}`} href="#/oiobv" onClick={(e) => { e.preventDefault(); document.getElementById(`ov-${title}`)?.scrollIntoView({ behavior: 'smooth' }); }}>
      <small>{title}</small>
      <b className={cls(g.lean)}>{g.read ? WORD[g.lean] : 'Loading…'}</b>
      <span className="ov-bar" role="img" aria-label={`Bullish ${share(1)}%, flat ${share(0)}%, bearish ${share(-1)}%`}>
        <i className="u" style={{ width: `${share(1)}%` }} /><i className="f" style={{ width: `${share(0)}%` }} /><i className="d" style={{ width: `${share(-1)}%` }} />
      </span>
      <span className="ov-nums num"><em className="up">▲ {g.count[1]}</em><em>– {g.count[0]}</em><em className="dn">▼ {g.count[-1]}</em>{g.impact != null && <em className={tone(g.impact)}>net {signed(g.impact)}%</em>}</span>
    </a>
  );
}

/** one side against the other, drawn from the middle: left is bearish, right is bullish */
function Pull({ x, text, title }: { x: number; text: string; title: string }) {
  const w = Math.min(50, Math.abs(x) * 50);
  return (
    <span className="ov-pull" title={title}>
      <span className="ov-track"><i className={x >= 0 ? 'u' : 'd'} style={x >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} /></span>
      <small>{text}</small>
    </span>
  );
}

/** where the price sits between the put wall (support) and the call wall (resistance) */
function Range({ o }: { o: OiAnalysis }) {
  const s = o.walls.support[0]?.strike;
  const r = o.walls.resistance[0]?.strike;
  const at = s != null && r != null && r > s ? Math.max(0, Math.min(100, ((o.ltp - s) / (r - s)) * 100)) : null;
  // only one wall: say which is missing and how far the other one is
  if (s == null || r == null) {
    const w = r ?? s;
    return (
      <span className="ov-range ov-one num">
        {w == null || !o.ltp ? <small className="muted">no walls yet</small> : (
          <>
            <b className={r != null ? 'dn' : 'up'}>{r != null ? 'Resistance' : 'Support'} {w}</b>
            <small className="muted">{Math.abs(((w - o.ltp) / o.ltp) * 100).toFixed(2)}% {w >= o.ltp ? 'above' : 'below'} price · no {r != null ? 'support' : 'resistance'} wall</small>
          </>
        )}
      </span>
    );
  }
  return (
    <span className="ov-range num">
      <b className="up" title="Support: the biggest put writing">{s ?? '—'}</b>
      <span className="ov-line">{at != null && <i style={{ left: `${at}%` }} />}</span>
      <b className="dn" title="Resistance: the biggest call writing">{r ?? '—'}</b>
    </span>
  );
}

function Row({ name, o, err, weight }: { name: string; o?: OiAnalysis; err?: string; weight: number | null }) {
  const [open, setOpen] = useState(false);
  const lean = leanOf(o?.oiScore ?? null);
  const f = o ? flowOf(o.rows) : null;
  return (
    <div className={`ov-item${lean > 0 ? ' bull' : lean < 0 ? ' bear' : ''}`}>
      <div className="ov-row">
        <button type="button" className="ov-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          <b>{open ? '▾' : '▸'} {name}</b>
          {weight != null && <small className="muted num">{weight.toFixed(1)}%</small>}
        </button>
        <span className="ov-px num">{o ? nf(o.ltp) : '—'} {o?.changePct != null && <i className={tone(o.changePct)}>{signed(o.changePct)}%</i>}</span>
        <span className="ov-lean">{o ? <><span className={`call ${cls(lean)}`}>{WORD[lean]}</span><small className="num muted">{signed(o.oiScore, 1)}</small></> : <small className="muted">{err ? 'not loaded' : 'loading…'}</small>}</span>
        {o && f ? (
          <>
            <Pull x={f.oi} text={f.oiLean > 0 ? 'Puts adding' : f.oiLean < 0 ? 'Calls adding' : 'Even'} title="Open interest added today: puts (support) against calls (resistance)" />
            <Pull x={f.obv} text={f.obvLean > 0 ? 'Buying' : f.obvLean < 0 ? 'Selling' : 'Even'} title="Volume flow (OBV): calls bought and puts sold pull right, the opposite pulls left" />
            <Range o={o} />
          </>
        ) : null}
      </div>
      {open && o && (
        <div className="ov-bars">
          <OiObvBars rows={o.rows} walls={o.walls} half={70} />
          <p className="small-note"><a className="link-btn" href={`#/chart/${encodeURIComponent(name)}`}>Open the chart →</a> PCR {o.pcr}{weight != null && o.changePct != null ? ` · index impact ${signed((weight * o.changePct) / 100)}` : ''}</p>
        </div>
      )}
      {open && !o && err && <p className="small-note warn-note">{err}</p>}
    </div>
  );
}

/** The whole market on one page: which way each group leans by option flow, then each name with its OI change and OBV by strike. */
export function OiOverview() {
  const { data: wts } = useLive<{ full: Record<string, Weights> } | null>('/data/weights', 3600000);
  const groups = useMemo(() => {
    const top = (ix: string): [string, number | null][] => Object.entries(wts?.full?.[ix] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const plain = (l: string[]): [string, number | null][] => l.map((n) => [n, null]);
    return [
      { title: 'Indices', items: plain(INDICES) },
      { title: 'NIFTY 50 top 10', items: top('NIFTY 50') },
      { title: 'BANK NIFTY top 10', items: top('NIFTY BANK') },
      { title: 'MCX', items: plain(MCX) },
    ];
  }, [wts]);
  const names = useMemo(() => [...new Set(groups.flatMap((g) => g.items.map(([n]) => n)))], [groups]);
  const { data, failed } = useChains(names);
  return (
    <>
      <div className="ov-sums">
        {groups.map((g) => <Summary key={g.title} title={g.title} reads={g.items.map(([n, w]) => readOf(n, data[n], w))} />)}
      </div>
      <p className="small-note muted">Lean is each name's option-flow score (+2 or more bullish, −2 or less bearish). Stock groups count by index weight. It is a count of today's flow, not a forecast.</p>
      {groups.map((g) => g.items.length > 0 && (
        <section key={g.title} id={`ov-${g.title}`} className="card ov-group" aria-label={g.title}>
          <h3>{g.title}</h3>
          <div className="ov-row ov-head" aria-hidden="true"><span>Name</span><span>Price</span><span>Lean</span><span>Open interest added</span><span>Money flow (OBV)</span><span>Support · price · resistance</span></div>
          {g.items.map(([n, w]) => <Row key={n} name={n} o={data[n]} err={failed[n]} weight={w} />)}
        </section>
      ))}
    </>
  );
}
