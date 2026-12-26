import { useEffect, useMemo, useState } from 'react';
import { api, universe } from '../api';
import { FutTab } from '../components/DetailTabs';
import { ChainTab } from '../components/ChainTab';
import { PositionsTab } from '../components/PositionsTab';
import { InstrumentPicker } from '../components/InstrumentPicker';
import { asOfQuery, nf, signed, tone, tradingDayNow } from '../lib/format';
import { ChartView } from './ChartView';
import { SignalsCard, SupportResistanceCard, q, useLive } from './DashboardPanels';
import { ALL_MCX, INDICES, change, label, useLines } from './NowBoard';

interface Call { outcome: string; agree: number; voting: number }
interface Pick { name: string; zone: string; changePct: number }
interface Screen { scanning: boolean; picks: Pick[] }
interface Scan { running: boolean; done: number; total: number; message: string | null; items: Record<string, { zone: string }> }
const ZONES = ['AST', 'ASO', 'BSO', 'BST'];

const SEL = 'groot.desk.name';
const MINE = 'groot.desk.mine';
const LOWER = ['Chain', 'Futures', 'Levels', 'Signals', 'Positions'] as const;
const isIndex = (n: string): boolean => INDICES.includes(n);

const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const keep = (k: string, v: unknown): void => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* not remembered */
  }
};

/** which way the signals lean, and its colour: the verdict itself is the one on the chart */
const toneOf = (c: Call): string => (/LONG/.test(c.outcome) ? 'up' : /SHORT/.test(c.outcome) ? 'dn' : 'flat');
const why = (c: Call): string => `${c.outcome} · ${c.agree} of ${c.voting} groups agree`;

/** the same read as the chip above the chart, for each name in the list; asked one at a time so the chart is not kept waiting */
function useCalls(names: string[]): Record<string, Call> {
  const [calls, setCalls] = useState<Record<string, Call>>({});
  const key = names.join('|') + asOfQuery();
  useEffect(() => {
    let off = false;
    let busy = false;
    const run = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      for (const n of names) {
        if (off) break;
        try {
          const r = await api<Call>(`/consensus?${q(n)}`);
          if (!off) setCalls((c) => ({ ...c, [n]: r }));
        } catch {
          /* that row shows no call */
        }
      }
      busy = false;
    };
    void run();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void run(); }, 300000);
    return () => { off = true; window.clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return calls;
}

function Row({ name, on, pct, price, call, zone, onPick, onRemove }: { name: string; on: boolean; pct: number | null; price: number | null; call?: Call; zone?: string; onPick: (n: string) => void; onRemove?: () => void }) {
  const dir = call ? toneOf(call) : 'flat';
  return (
    <li className={on ? 'on' : ''}>
      <button type="button" className="dk-row" onClick={() => onPick(name)} title={call ? why(call) : name} aria-current={on ? 'true' : undefined}>
        <span className="dk-name"><b>{label(name)}</b><small>{zone ? `9:15 ${zone}` : price != null ? nf(price) : ''}</small></span>
        <span className={`dk-pct num ${tone(pct)}`}>{pct == null ? '—' : `${signed(pct)}%`}</span>
        <span className={`dk-call ${dir}`}>{call ? (dir === 'up' ? '▲ lean' : dir === 'dn' ? '▼ lean' : 'flat') : ''}</span>
      </button>
      {onRemove && <button type="button" className="dk-x" onClick={onRemove} aria-label={`Remove ${name}`}>×</button>}
    </li>
  );
}

/** The list on the left of the Terminal: indices, commodities, your names and the day's 9:15 breakouts, each with its move and which way the signals lean. */
function StockList({ current: sel, pick }: { current: string; pick: (n: string) => void }) {
  const [mine, setMine] = useState<string[]>(() => read(MINE, [] as string[]));
  const { data: screen } = useLive<Screen>(`/insight/planscreen?day=${tradingDayNow()}${asOfQuery()}`, 120000);
  const picks = screen?.picks ?? [];
  // every breakout of the day comes from the 9:15 scan; the shortlist above only adds today's move and a call to the strongest
  const { data: scan, err: scanErr } = useLive<Scan>(`/scan915?day=${tradingDayNow()}`, 30000);
  const breakouts = useMemo(() => Object.entries(scan?.items ?? {})
    .filter(([n, it]) => ZONES.includes(it.zone) && !isIndex(n) && !ALL_MCX.includes(n))
    .map(([n, it]) => ({ name: n, zone: it.zone }))
    .sort((a, b) => ZONES.indexOf(a.zone) - ZONES.indexOf(b.zone) || a.name.localeCompare(b.name)), [scan]);
  const moves = Object.fromEntries(picks.map((p) => [p.name, p.changePct]));
  const runScan = (): void => { void api('/scan915/run', { method: 'POST', body: { day: tradingDayNow(), force: true } }).catch(() => undefined); };
  const fixed = useMemo(() => [...INDICES, ...ALL_MCX, ...mine], [mine]);
  const lines = useLines(fixed);
  const listed = useCalls([...new Set([...INDICES, ...ALL_MCX, ...mine, ...picks.map((p) => p.name)])]);
  // the selected name is also read on the chart's refresh, so its row and heading do not lag behind the chip
  const now = useLive<Call>(`/consensus?${q(sel)}`).data;
  const calls: Record<string, Call> = now ? { ...listed, [sel]: now } : listed;
  const [all, setAll] = useState<string[]>([]);
  useEffect(() => { universe().then((u) => setAll(Object.keys(u.names).sort())).catch(() => undefined); }, []);

  const row = (n: string, extra?: { zone?: string; pct?: number; remove?: boolean }) => (
    <Row key={n} name={n} on={sel === n} price={lines[n]?.ltp ?? null} pct={extra?.pct ?? change(lines[n])} call={calls[n]} zone={extra?.zone} onPick={pick} onRemove={extra?.remove ? () => { const next = mine.filter((x) => x !== n); setMine(next); keep(MINE, next); } : undefined} />
  );
  return (
    <aside className="dk-box dk-list" aria-label="Names">
      <div className="dk-add">
        <InstrumentPicker value="Add a name" options={[...ALL_MCX, ...all]} quick={INDICES} onChange={(n) => { if (!fixed.includes(n)) { const next = [...mine, n]; setMine(next); keep(MINE, next); } pick(n); }} />
      </div>
      <div className="dk-scroll">
        <h4>Indices</h4>
        <ul>{INDICES.map((n) => row(n))}</ul>
        <h4>Commodities</h4>
        <ul>{ALL_MCX.map((n) => row(n))}</ul>
        {mine.length > 0 && <><h4>My names</h4><ul>{mine.map((n) => row(n, { remove: true }))}</ul></>}
        <h4>9:15 breakouts{breakouts.length ? ` · ${breakouts.length}` : ''}</h4>
        {breakouts.filter((p) => !mine.includes(p.name)).length ? (
          <ul>{breakouts.filter((p) => !mine.includes(p.name)).map((p) => row(p.name, { zone: p.zone, pct: moves[p.name] }))}</ul>
        ) : (
          <div className="muted dk-none">
            <p>{scanErr ?? (scan?.running ? `Reading the 9:15 candles: ${scan.done} of ${scan.total}…` : scan?.message ?? (!scan ? 'Loading…' : Object.keys(scan.items).length ? 'No stock closed outside its 9:15 levels.' : `The 9:15 scan has not run for ${tradingDayNow()}.`))}</p>
            {scan && !scan.running && <button type="button" className="btn" onClick={runScan}>Run the 9:15 scan</button>}
          </div>
        )}
      </div>
    </aside>
  );
}

/** the rest of what is known about the selected chart's name */
function More({ current, pick }: { current: string; pick: (n: string) => void }) {
  const [tab, setTab] = useState<(typeof LOWER)[number]>(() => { const t = read<(typeof LOWER)[number]>('groot.desk.lower', 'Chain'); return LOWER.includes(t) ? t : 'Chain'; });
  return (
    <div className="dk-box dk-lower">
      <div className="dk-tabs" role="tablist">{LOWER.map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); keep('groot.desk.lower', t); }}>{t}</button>)}</div>
      <div className="dk-pad">
        {tab === 'Chain' && <ChainTab key={current} name={current} />}
        {tab === 'Positions' && <PositionsTab name={current} onPick={pick} />}
        {tab === 'Futures' && <FutTab key={current} name={current} />}
        {tab === 'Levels' && <SupportResistanceCard key={current} name={current} />}
        {tab === 'Signals' && <SignalsCard key={current} name={current} />}
      </div>
    </div>
  );
}

/** The Chart View with a list of names on the left. */
export function Desk({ name, go, dark }: { name: string | null; go: (p: string) => void; dark: boolean }) {
  return <ChartView name={name} day={null} go={go} dark={dark} list={(s) => <StockList {...s} />} below={(s) => <More {...s} />} />;
}
