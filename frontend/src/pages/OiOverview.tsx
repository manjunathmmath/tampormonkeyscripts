import { useEffect, useMemo, useState } from 'react';
import { api, type OiAnalysis } from '../api';
import { OiCompare } from '../components/OiCompare';
import { OiObvBars } from '../components/OiObvBars';
import { nf, signed, tone } from '../lib/format';
import { useRefresh } from '../lib/refresh';
import { q, useLive } from './DashboardPanels';
import { flowOf, flowWords, groupRead, leanOf, type Lean, type Read } from '../lib/oiGroup';

const INDICES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
const MCX = ['CRUDEOILM', 'GOLDM', 'SILVERM'];
type Weights = Record<string, number>;
const WORD: Record<Lean, string> = { 1: 'Bullish', [-1]: 'Bearish', 0: 'No clear side' } as Record<Lean, string>;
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
      <span className="ov-nums num"><em className="up">{g.count[1]} bullish</em><em>{g.count[0]} unclear</em><em className="dn">{g.count[-1]} bearish</em>{g.impact != null && <em className={tone(g.impact)}>net {signed(g.impact)}%</em>}</span>
    </a>
  );
}

/** One name as a card: the call in a word, then the open interest by strike drawn as a picture. */
function Tile({ name, o, err, weight }: { name: string; o?: OiAnalysis; err?: string; weight: number | null }) {
  const lean = leanOf(o?.oiScore ?? null);
  const f = o ? flowOf(o.rows) : null;
  return (
    <article className={`ov-tile is-${cls(lean)}`}>
      <header>
        <a href={`#/chart/${encodeURIComponent(name)}`} title="Open the chart">{name}</a>
        {weight != null && <small className="muted num">{weight.toFixed(1)}%</small>}
        {o && <span className={`call ${cls(lean)}`} title={`Option-flow score ${signed(o.oiScore, 1)}`}>{WORD[lean]}</span>}
      </header>
      {o && f ? (
        <>
          <p className="ov-tile-px num">{nf(o.ltp)} {o.changePct != null && <i className={tone(o.changePct)}>{signed(o.changePct)}%</i>}</p>
          <OiObvBars rows={o.rows} walls={o.walls} half={138} name={name} spot={o.ltp} />
          <p className="ov-why">{flowWords(f.oiLean, f.obvLean)}</p>
        </>
      ) : <p className="muted small-note">{err ?? 'Loading…'}</p>}
    </article>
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
  const [view, setView] = useState<'compare' | 'charts'>('compare');
  const [show, setShow] = useState<'both' | 'oi' | 'obv'>('both');
  const rowOf = (n: string) => { const o = data[n]; const l = leanOf(o?.oiScore ?? null); return { name: n, o, err: failed[n], verdict: WORD[l], lean: cls(l) }; };
  return (
    <>
      <div className="ov-sums">
        {groups.map((g) => <Summary key={g.title} title={g.title} reads={g.items.map(([n, w]) => readOf(n, data[n], w))} />)}
      </div>
      <div className="ov-modes">
        <div className="seg" role="group" aria-label="Layout">
          <button className={view === 'compare' ? 'on' : ''} onClick={() => setView('compare')}>Compare</button>
          <button className={view === 'charts' ? 'on' : ''} onClick={() => setView('charts')}>Large charts</button>
        </div>
        {view === 'compare' && (
          <div className="seg" role="group" aria-label="Show">
            <button className={show === 'both' ? 'on' : ''} onClick={() => setShow('both')}>Both</button>
            <button className={show === 'oi' ? 'on' : ''} onClick={() => setShow('oi')}>OI change</button>
            <button className={show === 'obv' ? 'on' : ''} onClick={() => setShow('obv')}>OBV</button>
          </div>
        )}
      </div>
      <p className="small-note muted">Bars above the line went up, bars below went down. Red is calls, green is puts. A red box marks the likely ceiling strike, a green box the floor. This reads today's option activity; it does not forecast the price.</p>
      {groups.map((g) => g.items.length > 0 && (
        <section key={g.title} id={`ov-${g.title}`} className="ov-group2" aria-label={g.title}>
          <h3>{g.title}</h3>
          {view === 'compare'
            ? <OiCompare rows={g.items.map(([n]) => rowOf(n))} show={show} />
            : <div className="ov-tiles">{g.items.map(([n, w]) => <Tile key={n} name={n} o={data[n]} err={failed[n]} weight={w} />)}</div>}
        </section>
      ))}
    </>
  );
}
