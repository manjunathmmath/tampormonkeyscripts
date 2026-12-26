import { Icon } from '../components/Icon';
import { Info } from '../components/Info';
import { IconButton } from '../components/IconButton';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type ScanState } from '../api';
import { asOfQuery, nf, signed, tradingDayNow } from '../lib/format';
import { useRefresh } from '../lib/refresh';
import { ChartPage, LAYERS_KEY, LAYER_DEFS, LAYER_GROUPS, type Layers } from './ChartPage';
import { FocusBody } from './Focus';
import { CompareTable, Readout } from '../components/Readout';
import { FutFlow } from '../components/FutFlow';
import { TradeTicket } from '../components/TradeTicket';
import { CurveCard, FinalVerdictCard, LiveContextCard, OrderFlowCard, SignalsCard, SqueezeCard, q, type Outlook } from './DashboardPanels';
import { CommodityGlobalCard, CommodityLevelsCard, CommodityVerdictCard } from './CommodityCards';
import { ChainTab } from '../components/ChainTab';
import { type DayJournal } from '../components/MarketPanel';
import { useAnswer } from '../lib/entryStore';
import { evaluate, minutesToClose, stageOf } from '../lib/rules';
import { change, label, useLines } from './NowBoard';
import { Card, Loading, useLive } from './DashboardPanels';

interface Mark { name: string; call: string; conf: string | null; dir: number; headline: string }
type Marks = Record<string, Mark>;
type Preset = 'Clean' | 'Standard' | 'Full';

const PANES_KEY = 'groot.cv.panes';
const LAYOUT_KEY = 'groot.cv.layout';
const PINS_KEY = 'groot.cv.pins';
// new keys: a panel closed in the older chart-first layout does not stay closed here
const BOARD_KEY = 'groot.cv.board2';
const DEFAULT_PANES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX', 'GOLDM', 'SILVERM', 'CRUDEOILM'];
const SETS_KEY = 'groot.cv.sets';
interface ChartSet { label: string; names: string[] }
/** Ready-made groups of charts; the layout is the number of names. */
const BUILT_IN: ChartSet[] = [
  { label: 'Index + Metals', names: ['NIFTY 50', 'NIFTY BANK', 'GOLDM', 'SILVERM'] },
  { label: 'Index', names: ['NIFTY 50', 'NIFTY BANK'] },
  { label: 'All indices', names: ['NIFTY 50', 'NIFTY BANK', 'SENSEX'] },
  { label: 'Metals', names: ['GOLDM', 'SILVERM'] },
  { label: 'Energy', names: ['CRUDEOILM', 'NATGASMINI'] },
  { label: 'MCX', names: ['GOLDM', 'SILVERM', 'CRUDEOILM', 'NATGASMINI'] },
];
const ZONES = ['AST', 'ASO', 'B/W', 'BSO', 'BST'] as const;
const NONE: Layers = { levels: false, walls: false, flow: false, range: false, dead: false, zones: false, trade: false, prob: false, react: false, fut: false, score: false, events: false, futpanel: false, profile: false, vwap: false, prevday: false, obv: false };
const PRESETS: Record<Preset, Layers> = {
  Clean: { ...NONE, levels: true },
  Standard: { ...NONE, levels: true, walls: true, range: true, dead: true, zones: true, trade: true, prob: true, react: true },
  Full: { levels: true, walls: true, flow: true, range: true, dead: true, zones: true, trade: true, prob: true, react: true, fut: true, score: true, events: true, futpanel: true, profile: true, vwap: true, prevday: true, obv: true },
};

const rd = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const wr = (k: string, v: unknown): void => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* not remembered */
  }
};

const badge = (m?: Mark): string => (!m ? '' : `${m.call === 'LONG' ? '▲' : m.call === 'SHORT' ? '▼' : m.call === 'WAIT' ? '◆' : '–'}${m.conf ? m.conf[0] : ''}`);
const markTone = (m?: Mark): string => (!m ? '' : m.call === 'LONG' ? 'up' : m.call === 'SHORT' ? 'dn' : 'flat');

/** The 9:15 board: every scanned name by where its first candle closed, with the Trade Focus call of the ones you have scanned, pinned names and filters. */
function Board({ onPick, current, marks, setMarks, narrow }: { onPick: (n: string) => void; current: string; marks: Marks; setMarks: (f: (m: Marks) => Marks) => void; narrow: boolean }) {
  const day = tradingDayNow();
  const { data: scan } = useLive<ScanState>(`/scan915?day=${day}${asOfQuery()}`, 600000);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'All' | 'HIGH' | 'Long' | 'Short'>('All');
  const [pins, setPins] = useState<string[]>(() => rd(PINS_KEY, [] as string[]));
  const [open, setOpen] = useState<Record<string, boolean>>({ AST: true, ASO: true, BSO: true, BST: true, 'B/W': false });
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const stop = useRef(false);
  const items = scan?.items ?? {};
  const needle = q.trim().toUpperCase();
  const pass = (n: string): boolean => {
    if (needle && !n.toUpperCase().includes(needle)) return false;
    if (show === 'All') return true;
    const m = marks[n];
    if (!m) return false;
    return show === 'HIGH' ? m.conf === 'HIGH' && (m.call === 'LONG' || m.call === 'SHORT') : show === 'Long' ? m.call === 'LONG' : m.call === 'SHORT';
  };
  const byZone = (z: string): string[] => Object.keys(items).filter((n) => items[n]!.zone === z && pass(n)).sort();
  const pinToggle = (n: string): void => {
    const next = pins.includes(n) ? pins.filter((x) => x !== n) : [...pins, n];
    setPins(next);
    wr(PINS_KEY, next);
  };
  const scanNames = async (names: string[]): Promise<void> => {
    stop.current = false;
    const todo = names.filter((n) => !marks[n]);
    setProg({ done: 0, total: todo.length });
    for (let i = 0; i < todo.length && !stop.current; i += 6) {
      const batch = todo.slice(i, i + 6);
      try {
        const r = await api<{ marks: Mark[] }>(`/marks?names=${encodeURIComponent(batch.join(','))}&day=${day}${asOfQuery()}`);
        setMarks((m) => ({ ...m, ...Object.fromEntries(r.marks.map((x) => [x.name, x])) }));
      } catch {
        /* a failed batch is skipped */
      }
      setProg({ done: Math.min(todo.length, i + batch.length), total: todo.length });
    }
    setProg(null);
  };
  const movers = [...ZONES.filter((z) => z !== 'B/W')].flatMap((z) => Object.keys(items).filter((n) => items[n]!.zone === z)).slice(0, 40);
  const chip = (n: string) => {
    const m = marks[n];
    return (
      <span key={n} className={`bchip-wrap${current === n ? ' cur' : ''}`}>
        <button className={`bchip ${markTone(m)}`} onClick={() => onPick(n)} title={m ? `${m.call}${m.conf ? ` (${m.conf})` : ''}: ${m.headline}` : `Open ${n}`}>
          {m && <i className="bmark">{badge(m)}</i>}
          {n}
        </button>
      </span>
    );
  };
  return (
    <aside className={`cv-board${narrow ? ' drawer' : ''}`} aria-label="9:15 board">
      <h3>9:15 board</h3><Info k="9:15 board" />
      <input className="set-search" placeholder="Find a name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a name" />
      <div className="seg" role="group" aria-label="Show">
        {(['All', 'HIGH', 'Long', 'Short'] as const).map((s) => <button key={s} className={show === s ? 'on' : ''} onClick={() => setShow(s)}>{s}</button>)}
      </div>
      <div className="cv-scan">
        {prog ? (
          <>
            <span className="muted num">{prog.done} of {prog.total}</span>
            <IconButton icon="stop" label="Stop the scan" tone="dn" onClick={() => { stop.current = true; }} />
          </>
        ) : (
          <>
            <IconButton icon="play" label="Scan movers: read the Trade Focus call of the names that closed outside the middle zone (about 40)" onClick={() => void scanNames(movers)} />
            <IconButton icon="scanner" label="Scan all names (several minutes)" onClick={() => void scanNames(Object.keys(items))} />
          </>
        )}
        <span className="muted">{Object.keys(marks).length} read</span>
      </div>
      {pins.length > 0 && (
        <section>
          <h4>Pinned <small>{pins.length}</small></h4>
          <div className="bchips">{pins.map((n) => <span key={n} className="pin-row">{chip(n)}<button className="link-btn" onClick={() => pinToggle(n)} aria-label={`Unpin ${n}`}>×</button></span>)}</div>
        </section>
      )}
      {ZONES.map((z) => {
        const list = byZone(z);
        return (
          <section key={z}>
            <button className={`bz z-${z.replace('/', '')}`} onClick={() => setOpen((o) => ({ ...o, [z]: !o[z] }))} aria-expanded={!!open[z] || !!needle}><span>{open[z] || needle ? '▾' : '▸'} {z}</span><small>{list.length}</small></button>
            {(open[z] || needle) && <div className="bchips">{list.map((n) => chip(n))}</div>}
          </section>
        );
      })}
      <IconButton icon="pin" label={pins.includes(current) ? `Unpin ${current}` : `Pin ${current}`} on={pins.includes(current)} onClick={() => pinToggle(current)} />
    </aside>
  );
}

/** The preset menu: the ready-made groups, and your own saved from the charts on screen. */
function SetMenu({ shown, onPick }: { shown: string[]; onPick: (names: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [own, setOwn] = useState<ChartSet[]>(() => rd(SETS_KEY, [] as ChartSet[]));
  const [label, setLabel] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event): void => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  const key = shown.join('|');
  const current = [...BUILT_IN, ...own].find((s) => s.names.join('|') === key)?.label;
  const keep = (next: ChartSet[]): void => { setOwn(next); wr(SETS_KEY, next); };
  const save = (): void => {
    const l = label.trim();
    if (!l) return;
    keep([...own.filter((s) => s.label !== l), { label: l, names: shown }]);
    setLabel('');
  };
  const row = (s: ChartSet) => (
    <button type="button" role="menuitem" className={`cv-set${current === s.label ? ' on' : ''}`} onClick={() => { onPick(s.names); setOpen(false); }}>
      <b>{s.label}</b><small>{s.names.join(' · ')}</small>
    </button>
  );
  return (
    <div className="cv-layers" ref={box}>
      <button type="button" className={`ibtn ibtn-count${open ? ' on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} title="Chart presets" aria-label="Chart presets"><Icon name="cards" size={18} /><b>{current ?? 'Presets'}</b></button>
      {open && (
        <div className="cv-menu cv-sets" role="menu">
          {BUILT_IN.map((s) => <div key={s.label} className="cv-set-row">{row(s)}</div>)}
          {own.map((s) => <div key={`own-${s.label}`} className="cv-set-row">{row(s)}<IconButton icon="trash" label={`Delete the preset ${s.label}`} onClick={() => keep(own.filter((x) => x.label !== s.label))} /></div>)}
          <form className="cv-set-save" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <input className="set-search" placeholder="Name these charts" value={label} maxLength={24} onChange={(e) => setLabel(e.target.value)} aria-label="Name for a new preset" />
            <button type="submit" className="btn" disabled={!label.trim()}>Save</button>
          </form>
        </div>
      )}
    </div>
  );
}

const IDX = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
const isMcx = (n: string): boolean => /^(CRUDE|GOLD|SILVER|NATGAS|NATURALGAS|COPPER|ZINC|LEAD|ALUMIN|NICKEL|MENTHA|COTTON)/.test(n);
const UNDERLYING: Record<string, string> = { 'NIFTY 50': 'NIFTY', 'NIFTY BANK': 'BANKNIFTY', SENSEX: 'SENSEX' };

/** The rulebook's one-line answer for this name (RULES ALLOW, WAIT or NO ENTRY) with its reason. */
function RulesCard({ name }: { name: string }) {
  const lines = useLines([name]);
  const other = name === 'NIFTY 50' ? 'NIFTY BANK' : 'NIFTY 50';
  const cons = useLive<{ outcome: string; deadZoneBand: { broken: unknown } | null }>(`/consensus?${q(name)}`).data;
  const otherCons = useLive<{ outcome: string }>(`/consensus?${q(other)}`).data;
  const out = useLive<Outlook>(`/outlook?${q(name)}`).data;
  const daily = useLive<{ trend: { verdict: string } | null }>(`/insight/daily?${q(name)}`, 300000).data;
  const focus = useLive<{ rows: { tone: string }[] }>(`/focus?${q(name)}`, 60000).data;
  const ex = useLive<{ today: string; indices: { name: string; options: { expiry: string }[] }[] }>('/data/expiries', 3600000).data;
  const ev = useLive<{ items: { untilMin: number; india: { level: string } }[] }>('/news/events', 300000).data;
  const jr = useLive<DayJournal>('/journal', 60000).data;
  const answer = useAnswer(name);
  const mcx = isMcx(name);
  const row = ex?.indices.find((r) => r.name === (mcx ? name : (UNDERLYING[name] ?? name)));
  const v = cons
    ? evaluate({
        name, call: cons.outcome,
        expiryToday: ex && row ? row.options.some((c) => c.expiry === ex.today) : null,
        minToClose: minutesToClose(Date.now(), mcx), plan: out?.ok ? out.plan : null, checks: answer?.checks ?? null,
        deadZone: !!cons.deadZoneBand && !cons.deadZoneBand.broken && /dead zone/i.test(cons.outcome),
        redGates: focus ? focus.rows.filter((r) => r.tone === 'bad').length : null,
        other: IDX.includes(name) && otherCons ? { name: label(other), call: otherCons.outcome } : null,
        eventInMin: (ev?.items ?? []).filter((e) => e.india.level === 'HIGH' && e.untilMin > -30).map((e) => e.untilMin).sort((a, b) => a - b)[0] ?? null,
        stage: stageOf(daily?.trend?.verdict) || null,
        day: jr ? { pnl: jr.guard.pnl, trades: jr.guard.trades, maxLoss: jr.guard.maxDailyLoss, maxTrades: jr.guard.maxTrades } : null,
      })
    : null;
  const chg = change(lines[name]);
  if (!v) return <p className="muted small-note">Reading the rules…</p>;
  return <div className={`ix-verdict ${v.verdict.tone}`}><b>{v.verdict.title}</b><span>{v.verdict.text}{chg != null ? ` · ${label(name)} ${signed(chg)}% today` : ''}</span></div>;
}

/** Everything about one chart's name, always shown under it: nothing to open and no tabs. */
function ChartDetails({ name }: { name: string }) {
  return <Readout name={name} rules={<RulesCard name={name} />} />;
}

export function PositionalTab({ name }: { name: string }) {
  const { data: p, err } = useLive<{ day?: string; rows?: { name: string; verdict: string; convictionPct: number | null; entry: number | null; stop: number | null; target: number | null; riskReward: number | null; since: { label: string; days: number } | null; primary: { label: string } | null }[] }>('/positional', 120000);
  const r = p?.rows?.find((x) => x.name === name);
  return (
    <Card title="Positional (swing, daily candles)">
      {!p ? <Loading what="the positional read" err={err} /> : !r ? (
        <p className="muted">{name} is not in the last scan{p.day ? ` (${p.day})` : ''}. Run a scan on the <a href="#/positional">Positional</a> page.</p>
      ) : (
        <ul className="srlist">
          <li><b>Verdict</b><span>{r.verdict}{r.convictionPct != null ? ` · ${r.convictionPct}%` : ''}</span></li>
          {r.primary && <li><b>View</b><span>{r.primary.label}</span></li>}
          {r.since && <li><b>Since</b><span>{r.since.label} · {r.since.days} d</span></li>}
          {r.entry != null && <li><b>Entry / stop / target</b><span className="num">{nf(r.entry)} / {r.stop != null ? nf(r.stop) : '—'} / {r.target != null ? nf(r.target) : '—'}</span></li>}
          {r.riskReward != null && <li><b>Reward : risk</b><span className="num">{r.riskReward.toFixed(1)}</span></li>}
        </ul>
      )}
    </Card>
  );
}

/** The Chart View of the old dashboard: 1, 2, 3, 4 or 6 charts at once, the 9:15 board with the Trade Focus marks and pinned names, view presets and an inspector with the gates, plan, levels, agreement and positional read of the selected chart. */
export interface Slot { current: string; pick: (name: string) => void }
export function ChartView({ name, day, go, dark, list, below }: { name: string | null; day: string | null; go: (p: string) => void; dark: boolean; list?: (s: Slot) => ReactNode; below?: (s: Slot) => ReactNode }) {
  // the Terminal is this screen with its own list of names on the left; it remembers its own charts
  const own = list ? '.desk' : '';
  const { refresh } = useRefresh();
  const narrow = typeof window !== 'undefined' && window.innerWidth < 900;
  const [layout, setLayout] = useState<number>(() => (narrow ? 1 : rd(LAYOUT_KEY + own, 1)));
  const [panes, setPanes] = useState<string[]>(() => rd(PANES_KEY + own, DEFAULT_PANES));
  const [act, setAct] = useState(0);
  const [layers, setLayers] = useState<Layers>(() => ({ ...PRESETS.Standard, ...rd<Partial<Layers>>(LAYERS_KEY, {}) }));
  // a wide, tall window docks the side panels and fills the height; anything smaller (a laptop, an iPad) gives the charts the room and opens the panels as drawers
  const [size, setSize] = useState(() => ({ w: typeof window === 'undefined' ? 1600 : window.innerWidth, h: typeof window === 'undefined' ? 900 : window.innerHeight }));
  useEffect(() => {
    const f = (): void => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', f);
    window.addEventListener('orientationchange', f);
    return () => { window.removeEventListener('resize', f); window.removeEventListener('orientationchange', f); };
  }, []);
  // fitted to the window from a laptop up, also with the browser zoomed in (about 1280 by 620); a short window starts with the lower panel folded
  const wide = size.w >= 1280 && size.h >= 620;
  // a wide window keeps the 9:15 board and the details panel fixed beside the charts, open unless closed; smaller screens open them as drawers
  const [boardDocked, setBoardDocked] = useState<boolean>(() => rd(BOARD_KEY, true));
  const [drawer, setDrawer] = useState(false);
  const docked = wide;
  const board = docked ? boardDocked : drawer;
  const toggleBoard = (): void => { if (docked) { setBoardDocked(!boardDocked); wr(BOARD_KEY, !boardDocked); } else setDrawer(!drawer); };
  // full screen: only the toolbar and the charts, for the most room on a tablet
  const [full, setFull] = useState(false);
  useEffect(() => {
    document.body.classList.toggle('cv-full', full);
    if (!full) return () => document.body.classList.remove('cv-full');
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', esc); document.body.classList.remove('cv-full'); };
  }, [full]);
  const [layerMenu, setLayerMenu] = useState(false);
  const dayKey = `${tradingDayNow()}|${asOfQuery()}`;
  const [allMarks, setAllMarks] = useState<Record<string, Marks>>(() => rd('groot.cv.marks', {} as Record<string, Marks>));
  const marks = allMarks[dayKey] ?? {};
  const setMarks = (f: (m: Marks) => Marks): void =>
    setAllMarks((all) => {
      const next = { [dayKey]: f(all[dayKey] ?? {}) };
      wr('groot.cv.marks', next);
      return next;
    });
  // a name in the address opens in the selected chart
  useEffect(() => {
    if (!name) return;
    setPanes((p) => {
      const n = [...p];
      n[act] = name;
      wr(PANES_KEY + own, n);
      return n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  const setLay = (l: Layers): void => {
    setLayers(l);
    wr(LAYERS_KEY, l);
  };
  const preset = useMemo(() => (Object.keys(PRESETS) as Preset[]).find((k) => JSON.stringify(PRESETS[k]) === JSON.stringify(layers)) ?? null, [layers]);
  const pickLayout = (n: number): void => {
    setLayout(n);
    wr(LAYOUT_KEY + own, n);
    setAct((a) => Math.min(a, n - 1));
  };
  const setName = (i: number, n: string): void =>
    setPanes((p) => {
      const nx = [...p];
      nx[i] = n;
      wr(PANES_KEY + own, nx);
      return nx;
    });
  // a preset fills the first charts and sets how many are shown; the other panes keep their names
  const pickSet = (names: string[]): void => {
    setPanes((p) => {
      const nx = [...names, ...p.slice(names.length)];
      wr(PANES_KEY + own, nx);
      return nx;
    });
    pickLayout(names.length);
    setAct(0);
  };
  const cur = panes[act] ?? 'NIFTY 50';
  const layouts = narrow ? [1, 2] : [1, 2, 3, 4, 6];
  const phone = typeof window !== 'undefined' && window.innerWidth < 760;
  const gridRef = useRef<HTMLDivElement>(null);
  // every "Why" and "more numbers" fold is shown open, including the ones that arrive with later data
  // charts side by side start at the same height: each header takes the tallest one's height
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const heads = (): HTMLElement[] => [...grid.querySelectorAll<HTMLElement>('.pane-card')];
    let frame = 0;
    const even = (): void => {
      const all = heads();
      all.forEach((e) => { e.style.minHeight = ''; });
      if (!grid.classList.contains('aligned') || all.length < 2) return;
      // only those actually on the same line: on a phone the charts are one under another
      const rows = new Map<number, HTMLElement[]>();
      for (const e of all) { const top = Math.round(e.getBoundingClientRect().top); rows.set(top, [...(rows.get(top) ?? []), e]); }
      for (const row of rows.values()) {
        const h = Math.max(...row.map((e) => e.offsetHeight));
        row.forEach((e) => { e.style.minHeight = `${h}px`; });
      }
    };
    const later = (): void => { cancelAnimationFrame(frame); frame = requestAnimationFrame(even); };
    const seen = new MutationObserver(later);
    seen.observe(grid, { childList: true, subtree: true, characterData: true });
    window.addEventListener('resize', later);
    later();
    return () => { cancelAnimationFrame(frame); seen.disconnect(); window.removeEventListener('resize', later); };
  });
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const openAll = (): void => el.querySelectorAll('details:not([open])').forEach((x) => x.setAttribute('open', ''));
    openAll();
    const watch = new MutationObserver(openAll);
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  const [gridW, setGridW] = useState(0);
  useEffect(() => {
    const e = gridRef.current;
    if (!e) return;
    const f = (): void => setGridW(e.clientWidth);
    f();
    const ro = new ResizeObserver(f);
    ro.observe(e);
    return () => ro.disconnect();
  }, []);
  const wanted = layout === 1 || (phone && layout <= 2) ? 1 : layout === 2 ? 2 : layout === 4 ? 2 : 3;
  // never squeeze a chart below about 440px: fewer columns instead (the charts then stack and the page scrolls)
  const cols = gridW ? Math.max(1, Math.min(wanted, Math.floor((gridW + 10) / 450))) : wanted;
  // the page is one screen: the chart view takes what is left below the app's own bars, and the charts give way to the readouts
  const root = useRef<HTMLDivElement>(null);
  const fit = layout <= cols;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const put = (): void => { el.style.setProperty('--cv-top', `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`); };
    put();
    window.addEventListener('resize', put);
    return () => window.removeEventListener('resize', put);
  });
  return (
    <div ref={root} className={`chartview compact stacked cockpit${full ? ' full' : ''}${list ? ' with-list' : ''}`}>
      <div className="cv-bar">
        <div className="seg" role="group" aria-label="Charts">
          <span className="seg-l">Charts</span>
          {layouts.map((n) => <button key={n} className={layout === n ? 'on' : ''} onClick={() => pickLayout(n)}>{n}</button>)}
        </div>
        <SetMenu shown={panes.slice(0, layout)} onPick={pickSet} />
        <div className="seg" role="group" aria-label="View">
          <span className="seg-l">View</span>
          {(Object.keys(PRESETS) as Preset[]).map((k) => <button key={k} className={preset === k ? 'on' : ''} onClick={() => setLay(PRESETS[k])}>{k}</button>)}
        </div>
        <div className="cv-layers">
          <button type="button" className={`ibtn ibtn-count${layerMenu ? ' on' : ''}`} onClick={() => setLayerMenu(!layerMenu)} aria-expanded={layerMenu} title="Layers on the chart" aria-label="Layers on the chart"><Icon name="sliders" size={18} /><b>{LAYER_DEFS.filter(([k]) => layers[k]).length}</b></button>
          {layerMenu && (
            <div className="cv-menu" role="menu">
              {LAYER_GROUPS.map((g) => (
                <div key={g.title} className="cv-menu-group">
                  <h6>{g.title}</h6>
                  {g.keys.map((k) => <label key={k}><input type="checkbox" checked={layers[k]} onChange={() => setLay({ ...layers, [k]: !layers[k] })} /> {LAYER_DEFS.find((d) => d[0] === k)![1]}</label>)}
                </div>
              ))}
            </div>
          )}
        </div>
        {!list && <IconButton icon="board" label="9:15 board" on={board} onClick={toggleBoard} />}
        <IconButton icon="expand" label={full ? 'Leave full screen (Esc)' : 'Full screen charts'} on={full} onClick={() => setFull(!full)} />
        <IconButton icon="refresh" label="Refresh all charts" onClick={() => void refresh()} />
        <span className="cv-about"><Info k="chart view" />{marks[cur] && <small title="Trade Focus of the selected chart">{cur}: {marks[cur]!.call}{marks[cur]!.conf ? ` (${marks[cur]!.conf})` : ''}</small>}</span>
      </div>
      <TradeTicket names={panes.slice(0, layout)} />
      <div className="cv-body">
        {list?.({ current: cur, pick: (n) => setName(act, n) })}
        {!list && !wide && drawer && <div className="cv-backdrop" onClick={() => setDrawer(false)} aria-hidden="true" />}
        {!list && board && <Board onPick={(n) => { setName(act, n); if (!docked) setDrawer(false); }} current={cur} marks={marks} setMarks={setMarks} narrow={narrow} />}
        <div className="cv-main">
        <div className={`cv-grid${layout === 3 && cols === 2 ? ' odd' : ''}${cols > 1 ? ' aligned' : ''}`} ref={gridRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, ['--cvh' as string]: `max(${narrow ? 300 : 280}px, calc((100dvh - ${narrow ? 300 : 260}px) / ${Math.ceil(layout / cols)}))` }}>
          {panes.slice(0, layout).map((n, i) => (
            <div className="cv-cell" key={i}>
              <ChartPage name={n} day={day} go={go} dark={dark} embedded showOi={false} layersIn={layers} onName={(x) => setName(i, x)} active={layout > 1 && act === i} onActive={() => setAct(i)} />
            </div>
          ))}
        </div>
        <CompareTable names={panes.slice(0, layout)} rules={(n) => <RulesCard name={n} />} />
        {below?.({ current: cur, pick: (n) => setName(act, n) })}
        </div>
      </div>
    </div>
  );
}
