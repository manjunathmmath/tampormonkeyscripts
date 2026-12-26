import { Fragment, useEffect, useMemo, useState } from 'react';
import { api, type ScanState } from '../api';
import { dayFor, getSnapshot, signed, tone } from '../lib/format';
import { Loading, useLive } from './DashboardPanels';
import { IconButton } from '../components/IconButton';
import { PosDetails, type Row as PosRow } from '../components/PosChip';
import { TrackBell } from '../components/TrackBell';
import { WeightedPositional } from '../components/WeightedPositional';
import { PositionalTable } from '../components/PositionalTable';

export interface PRow {
  name: string;
  verdict: string;
  convictionPct: number | null;
  ltp: number;
  entry: number | null;
  stop: number | null;
  target: number | null;
  riskReward: number | null;
  tradeable: boolean;
  pctChg20: number;
  trendLabel: string;
  breakoutLabel: string;
  relStrength: number;
  oiLabel: string;
  curveLabel: string;
  overlayTotal: number;
  primary: { label: string; dir?: number } | null;
  since: { label: string; days: number; favPct: number | null; advice: string; atLeast?: boolean } | null;
  extensionNote?: string;
  exitCriteria?: string;
  at?: number;
  swing?: SwingRule | null;
  bounce?: { kind: 'bounce' | 'pullback'; pct: number | null; n: number; allPct: number | null; allN: number } | null;
}
export interface Tally { n: number; target: number; stop: number; sumR: number }
export interface SwingRule { call: 'BUY' | 'WAIT_BUY' | 'SELL' | 'WAIT_SELL' | 'NONE'; entry: number | null; stop: number | null; target: number | null; from50: number | null; rule: Tally; any: Tally; timing?: Record<'EARLY' | 'MID' | 'LATE' | 'NOT', Tally> }
export interface PState {
  state?: string;
  day?: string;
  running: boolean;
  total: number;
  done: number;
  current: string | null;
  error: string | null;
  rows: PRow[];
  market: { buy: number; sell: number; watch: number; scanned: number; net?: number; label: string };
}

type Scope = 'dashboard' | 'all' | 'nifty50' | 'banknifty' | 'mcx' | 'ASO' | 'BSO' | 'Z915';
const SCOPES: { id: Scope; label: string; tip: string }[] = [
  { id: 'all', label: 'ALL F&O', tip: 'Every F&O stock, the two indices and the MCX names (minutes)' },
  { id: 'ASO', label: 'ASO', tip: 'Names whose 9:15 candle closed in the ASO zone' },
  { id: 'BSO', label: 'BSO', tip: 'Names whose 9:15 candle closed in the BSO zone' },
  { id: 'Z915', label: '9:15', tip: 'Every name that closed outside the B/W zone at 9:15 (AST, ASO, BSO, BST)' },
  { id: 'nifty50', label: 'NIFTY 50', tip: 'The index and its 50 stocks' },
  { id: 'banknifty', label: 'BANK NIFTY', tip: 'The index and its stocks' },
  { id: 'dashboard', label: 'WEIGHTED', tip: 'The two indices and the live top-10 stocks of each' },
  { id: 'mcx', label: 'INDEX + MCX', tip: 'NIFTY 50, Bank Nifty, SENSEX and the commodities' },
];

type Call = SwingRule['call'];
const CALL: Record<Call, { label: string; tone: string; say: string }> = {
  BUY: { label: 'Buy', tone: 'up', say: 'uptrend, price near its 50-day average' },
  WAIT_BUY: { label: 'Wait for a dip', tone: 'warn', say: 'uptrend, but the price has run ahead' },
  SELL: { label: 'Sell', tone: 'dn', say: 'downtrend, price near its 50-day average' },
  WAIT_SELL: { label: 'Wait for a bounce', tone: 'warn', say: 'downtrend, but the price has already fallen far' },
  NONE: { label: 'No trade', tone: 'flat', say: 'no clear trend' },
};
const TABS: (Call | 'ALL')[] = ['BUY', 'SELL', 'WAIT_BUY', 'WAIT_SELL', 'NONE', 'ALL'];
const timingOf = (r: PRow): string => r.since?.label?.split(' ')[0]?.toUpperCase() ?? 'NO READ';
const TIMING_ORDER = ['EARLY', 'MID', 'LATE', 'NOT', 'NO READ'];
/** fewer past trades than this say nothing about one stock */
const MIN_TRADES = 8;
/** a timing group smaller than this is greyed: a few trades swing its average widely */
const MIN_SPLIT = 30;
const pctOf = (k: number, n: number): number => (n ? Math.round((k / n) * 100) : 0);
const avgR = (t: Tally): number => (t.n ? t.sumR / t.n : 0);
const add = (a: Tally, b: Tally): Tally => ({ n: a.n + b.n, target: a.target + b.target, stop: a.stop + b.stop, sumR: a.sumR + b.sumR });
const ZERO: Tally = { n: 0, target: 0, stop: 0, sumR: 0 };
const SORTS: Record<string, (a: PRow, b: PRow) => number> = {
  'Best record': (a, b) => score(b) - score(a),
  Name: (a, b) => a.name.localeCompare(b.name),
  'Earliest first': (a, b) => TIMING_ORDER.indexOf(timingOf(a)) - TIMING_ORDER.indexOf(timingOf(b)) || (a.since?.days ?? 1e9) - (b.since?.days ?? 1e9),
  '20-day move': (a, b) => Math.abs(b.pctChg20) - Math.abs(a.pctChg20),
};
const stageOf = (r: PRow): string => {
  const d = r.primary?.dir;
  if (d === 1) return 'Stage 2 confirmed';
  if (d === -1) return 'Stage 4 confirmed';
  const label = r.primary?.label?.split('(')[0]?.trim() ?? '';
  return d === 0.5 ? 'Stage 2 forming' : d === -0.5 ? 'Stage 4 forming' : label.replace(' — ', ', ');
};
const TIMING: Record<string, { label: string; tone: string; say: string }> = {
  EARLY: { label: 'Early', tone: 'up', say: 'under 2.5 average daily ranges travelled' },
  MID: { label: 'Mid', tone: 'warn', say: '2.5 to 6 daily ranges travelled' },
  LATE: { label: 'Late', tone: 'dn', say: '6 daily ranges or more, or stretched from the 50-day average' },
  NOT: { label: 'Not working', tone: 'dn', say: 'price is behind where the view started' },
};
/** rows with enough past trades first, by their average result */
const score = (r: PRow): number => (r.swing && r.swing.rule.n >= MIN_TRADES ? avgR(r.swing.rule) : -99);

const KEY = 'groot.pos';
const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(`${KEY}.${k}`);
    return v == null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
};
const save = (k: string, v: unknown): void => {
  try {
    localStorage.setItem(`${KEY}.${k}`, JSON.stringify(v));
  } catch {
    /* kept for this visit only */
  }
};

/** The swing screener: choose what to scan; each name gets a price-only rating, a plan and the record of that same rule on its own past. */
export function Positional({ go }: { go: (p: string) => void }) {
  const [fast, setFast] = useState(false);
  const { data: s, err } = useLive<PState>('/positional', 3000, fast);
  useEffect(() => setFast(!!s && !s.state && s.running), [s]);
  const { data: zones } = useLive<ScanState>(`/scan915?day=${dayFor('NIFTY 50')}`, 60000);
  const [scope, setScope] = useState<Scope>(() => read<Scope>('scope', 'dashboard'));
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<string>(() => read('sort2', 'Best record'));
  const [tab, setTab] = useState<Call | 'ALL'>(() => read('call', 'BUY'));
  useEffect(() => save('call', tab), [tab]);
  const [when_, setWhen] = useState('ANY');
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [view, setView] = useState<'table' | 'list' | 'weights'>(() => read('view2', 'table'));
  useEffect(() => save('view2', view), [view]);
  useEffect(() => save('scope', scope), [scope]);
  useEffect(() => save('sort2', sort), [sort]);

  const scanned = !!s && !s.state;
  const running = scanned && s.running;
  const zoneNames = (zs: string[]): string[] => Object.entries(zones?.items ?? {}).filter(([, v]) => zs.includes(v.zone)).map(([n]) => n);
  const scopeNames = (sc: Scope): string[] | null => (sc === 'ASO' ? zoneNames(['ASO']) : sc === 'BSO' ? zoneNames(['BSO']) : sc === 'Z915' ? zoneNames(['AST', 'ASO', 'BSO', 'BST']) : null);

  const start = async (names: string[] | null, scp: Scope | null, label: string, fresh: boolean): Promise<void> => {
    setBusy(label);
    setMsg(null);
    try {
      const snap = getSnapshot();
      const body = { ...(names ? { names, fresh } : { scope: scp ?? 'dashboard', fresh }), ...(snap ? { asOf: snap } : {}) };
      await api('/positional/scan', { method: 'POST', body });
      setFast(true);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const scanScope = (): Promise<void> => {
    const names = scopeNames(scope);
    if (names && !names.length) {
      setMsg('No names in that 9:15 zone yet (the 9:15 scan has not run, or none closed there).');
      return Promise.resolve();
    }
    // the list shows what you asked for: a scan of a group replaces the earlier results (scanning one name again, or adding index stocks, keeps them)
    return start(names, names ? null : scope, 'scope', true);
  };
  const stop = (): Promise<unknown> => api('/positional/stop', { method: 'POST', body: {} }).catch(() => undefined);

  const rowsAll = scanned ? s.rows : [];
  const [one, setOne] = useState('');
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => { api<{ names: string[] }>('/positional/names?scope=all').then((r) => setKnown(r.names)).catch(() => undefined); }, []);
  const addOne = (): void => {
    const n = one.trim().toUpperCase();
    if (!n) return;
    if (known.length && !known.includes(n)) { setMsg(`${n} is not a name the screener knows. Pick one from the list.`); return; }
    setOne('');
    void start([n], null, n, false);
  };
  // choosing names: the scope's list with some taken out
  const [picking, setPicking] = useState<string[] | null>(null);
  const [out, setOut] = useState<string[]>([]);
  const choose = async (): Promise<void> => {
    if (picking) { setPicking(null); return; }
    setOut([]);
    try {
      setPicking(scopeNames(scope) ?? (await api<{ names: string[] }>(`/positional/names?scope=${scope}`)).names);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => setPicking(null), [scope]);
  // results of an earlier trading day are old: a short list is read again by itself, a long one waits for the button
  const today = dayFor('NIFTY 50');
  const old = scanned && !!s.day && s.day < today && !getSnapshot();
  const [refreshed, setRefreshed] = useState('');
  useEffect(() => {
    if (!old || running || !s || s.state || s.rows.length > 60 || !s.rows.length || refreshed === today) return;
    setRefreshed(today);
    void start(s.rows.map((r) => r.name), null, 'rescan', true);
  }, [old, running, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const oldest = rowsAll.reduce<number | null>((a, r) => (r.at && (a == null || r.at < a) ? r.at : a), null);
  const when = (ms: number): string => new Date(ms).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const needle = q.trim().toLowerCase();
  const found = useMemo(() => rowsAll.filter((r) => !needle || r.name.toLowerCase().includes(needle)), [rowsAll, needle]);
  const callOf = (r: PRow): Call | null => r.swing?.call ?? null;
  const inTab = found.filter((r) => tab === 'ALL' || callOf(r) === tab);
  const shown = inTab.filter((r) => when_ === 'ANY' || timingOf(r) === when_).sort(SORTS[sort] ?? SORTS['Best record']!);
  const unrated = scanned ? rowsAll.filter((r) => !r.swing).length : 0;
  // the rule's record across every name scanned: far more cases than any one stock has
  const pooled = (side: 'BUY' | 'SELL'): { rule: Tally; any: Tally } =>
    rowsAll.reduce((t, r) => {
      const c = callOf(r);
      const own = side === 'SELL' ? c === 'SELL' || c === 'WAIT_SELL' : c !== 'SELL' && c !== 'WAIT_SELL';
      return r.swing && own ? { rule: add(t.rule, r.swing.rule), any: add(t.any, r.swing.any) } : t;
    }, { rule: ZERO, any: ZERO });

  const byTiming = (side: 'BUY' | 'SELL') =>
    (['EARLY', 'MID', 'LATE', 'NOT'] as const).map((k) => ({
      k,
      t: rowsAll.reduce((a, r) => {
        const c = callOf(r);
        const mine = side === 'SELL' ? c === 'SELL' || c === 'WAIT_SELL' : c !== 'SELL' && c !== 'WAIT_SELL';
        const x = r.swing?.timing?.[k];
        return mine && x ? add(a, x) : a;
      }, ZERO),
    }));

  const record = (side: 'BUY' | 'SELL') => {
    const { rule, any } = pooled(side);
    if (!rule.n) return null;
    const better = avgR(rule) - avgR(any);
    const verdict = avgR(rule) <= 0 ? 'lost money in the past' : better >= 0.05 ? 'did better than entering on any day' : 'did no better than entering on any day';
    const t = avgR(rule) <= 0 ? 'dn' : better >= 0.05 ? 'up' : 'warn';
    return (
      <div className={`sw-rec ${t}`} title={`Every past trade of the ${side.toLowerCase()} rule on the names scanned: entry at the next day's open, stop 1.5 and target 2.5 average daily ranges, 20 sessions at most. Results are in units of the risk and before costs. "Any day" is the same trade entered without the rule.`}>
        <small>{side === 'BUY' ? 'Buy rule' : 'Sell rule'} · {rule.n.toLocaleString('en-IN')} past trades</small>
        <b>{verdict}</b>
        <span className="num">Average {signed(avgR(rule), 2)} × risk · target {pctOf(rule.target, rule.n)}% · stop {pctOf(rule.stop, rule.n)}%</span>
        <span className="num muted">Any day: {signed(avgR(any), 2)} × risk · target {pctOf(any.target, any.n)}% · stop {pctOf(any.stop, any.n)}%</span>
        {byTiming(side).some((x) => x.t.n > 0) && (
          <table className="sw-split num">
            <thead><tr><th>Entered</th><th>Trades</th><th>Average × risk</th><th>Target</th><th>Stop</th></tr></thead>
            <tbody>
              {byTiming(side).map(({ k, t: x }) => (
                <tr key={k} className={x.n < MIN_SPLIT ? 'thin' : ''} title={x.n < MIN_SPLIT ? 'Too few trades to compare' : TIMING[k]!.say}>
                  <th>{TIMING[k]!.label}</th>
                  <td>{x.n.toLocaleString('en-IN')}</td>
                  <td className={x.n < MIN_SPLIT ? '' : avgR(x) > 0 ? 'up' : 'dn'}>{x.n ? signed(avgR(x), 2) : '—'}</td>
                  <td>{x.n ? `${pctOf(x.target, x.n)}%` : '—'}</td>
                  <td>{x.n ? `${pctOf(x.stop, x.n)}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  };

  const own = (r: PRow) => {
    const t = r.swing?.rule;
    if (!t || !t.n) return <span className="muted">never before</span>;
    if (t.n < MIN_TRADES) return <span className="muted">only {t.n} past trades</span>;
    return <><b className={avgR(t) > 0 ? 'up' : 'dn'}>{signed(avgR(t), 2)} × risk</b><small className="muted block">target {t.target} of {t.n} · stop {t.stop}</small></>;
  };
  const price = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 1 }));

  return (
    <div className="page positional-page">
      <header className="page-head">
        <div>
          <h1>Positional screener</h1>
          <p className="sub">Swing trades from daily prices{s && !s.state && s.day ? ` · data as of ${s.day}` : ''}{oldest ? ` · read ${when(oldest)}` : ''}</p>
        </div>
        <div className="seg" role="group" aria-label="View">
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Full table</button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>Swing rule</button>
          <button className={view === 'weights' ? 'on' : ''} onClick={() => setView('weights')}>Index weights</button>
        </div>
      </header>
      {old && !running && (
        <p className="banner" role="status">These results are for {s!.day}; the latest trading day is {today}. <button className="btn" disabled={!!busy} onClick={() => void start(s!.rows.map((r) => r.name), null, 'rescan', true)}>Scan the {rowsAll.length} again</button></p>
      )}

      <section className="card pos-controls">
        <div className="pos-scope" role="group" aria-label="What to scan">
          {SCOPES.map((o) => (
            <button key={o.id} className={`chip ${scope === o.id ? 'on' : ''}`} title={o.tip} onClick={() => setScope(o.id)}>{o.label}</button>
          ))}
          <button className="btn primary" disabled={!!busy || running} onClick={() => void scanScope()}>▸ Scan {SCOPES.find((x) => x.id === scope)?.label}</button>
          {running && <IconButton icon="stop" label="Stop the scan" tone="dn" onClick={() => void stop()} />}
          {scanned && s.rows.length > 0 && <IconButton icon="refresh" label={`Re-scan the ${s.rows.length} names shown`} disabled={!!busy || running} onClick={() => void start(s.rows.map((r) => r.name), null, 'rescan', true)} />}
        </div>
        <div className="pos-add">
          <input list="pos-names" value={one} placeholder="Add a stock…" aria-label="Scan one stock" onChange={(e) => setOne(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addOne()} />
          <datalist id="pos-names">{known.map((n) => <option key={n} value={n} />)}</datalist>
          <button className="btn" disabled={!one.trim() || !!busy || running} onClick={addOne}>Scan it</button>
          <button className={`chip ${picking ? 'on' : ''}`} onClick={() => void choose()}>Choose names</button>
        </div>
        {picking && (
          <div className="pos-pick">
            <div className="pos-add">
              <span className="small-note">{picking.length - out.length} of {picking.length} ticked</span>
              <button className="chip" onClick={() => setOut([])}>All</button>
              <button className="chip" onClick={() => setOut(picking)}>None</button>
              <button className="btn primary" disabled={out.length === picking.length || !!busy || running} onClick={() => { const names = picking.filter((n) => !out.includes(n)); setPicking(null); void start(names, null, 'picked', true); }}>Scan the ticked</button>
            </div>
            <div className="pos-pick-list">{picking.map((n) => <label key={n}><input type="checkbox" checked={!out.includes(n)} onChange={() => setOut(out.includes(n) ? out.filter((x) => x !== n) : [...out, n])} /> {n}</label>)}</div>
          </div>
        )}
        {running && (
          <div className="pos-prog" role="status">
            <div className="bar"><i style={{ width: `${s.total ? (s.done / s.total) * 100 : 0}%` }} /></div>
            <span className="small-note">Scanning {s.done} of {s.total}{s.current ? ` — ${s.current}` : ''}.</span>
          </div>
        )}
        {(msg || (scanned && s.error)) && <p className="small-note warn-note">{msg ?? s?.error}</p>}
      </section>

      {view === 'weights' ? (
        <WeightedPositional rows={rowsAll} day={s && !s.state ? s.day : undefined} busy={!!busy || running} onScan={(names) => void start(names, null, 'weights', false)} go={go} />
      ) : !s ? (
        <Loading what="the screener" err={err} />
      ) : !scanned ? (
        <p className="muted state-note">Not scanned yet. Pick what to scan above and press Scan.</p>
      ) : view === 'table' ? (
        <PositionalTable rows={rowsAll} market={s.market} day={s.day ?? today} busy={!!busy || running} onScan={(n) => void start([n], null, n, false)} go={go} dayFor={dayFor} />
      ) : (
        <>
          {unrated > 0 && !running && <p className="banner">{unrated} names were read before this rating existed. Press the re-scan button to rate them.</p>}
          <div className="sw-recs">{record('BUY')}{record('SELL')}</div>

          <div className="pos-tabs" role="tablist" aria-label="Rating">
            {TABS.map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={`ptab ${t === 'ALL' ? '' : CALL[t].tone} ${tab === t ? 'on' : ''}`} title={t === 'ALL' ? 'Every name' : CALL[t].say} onClick={() => setTab(t)}>
                {t === 'ALL' ? 'All' : CALL[t].label} <small>{t === 'ALL' ? found.length : found.filter((r) => callOf(r) === t).length}</small>
              </button>
            ))}
            <input type="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the results" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">{Object.keys(SORTS).map((k) => <option key={k}>{k}</option>)}</select>
          </div>

          <div className="sw-when" role="group" aria-label="Timing">
            <span>Timing</span>
            <button className={`chip ${when_ === 'ANY' ? 'on' : ''}`} onClick={() => setWhen('ANY')}>Any <small>{inTab.length}</small></button>
            {Object.entries(TIMING).map(([k, t]) => (
              <button key={k} className={`chip ${when_ === k ? 'on' : ''}`} title={t.say} onClick={() => setWhen(k)}>{t.label} <small>{inTab.filter((r) => timingOf(r) === k).length}</small></button>
            ))}
          </div>

          <div className="tablewrap pos-table">
            <table className="tbl sw-tbl">
              <thead>
                <tr><th>Name</th><th>What to do</th><th title="How far the move has already gone since the view began">Timing</th><th>Price</th><th>Entry</th><th>Stop</th><th>Target</th><th title="This rule's past trades on this name alone">Its own record</th><th>20 days</th></tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const w = r.swing;
                  const c = w ? CALL[w.call] : null;
                  return (
                    <Fragment key={r.name}>
                      <tr className={`prow ${c?.tone ?? ''} ${open === r.name ? 'open' : ''}`}>
                        <td className="pname">
                          <button className="chev" aria-label={`Details of ${r.name}`} aria-expanded={open === r.name} onClick={() => setOpen(open === r.name ? null : r.name)}>{open === r.name ? '⌄' : '›'}</button>
                          <b>{r.name}</b>
                          <span className="rowtools">
                            <button className="icon-btn" title={`Scan ${r.name} again`} disabled={!!busy || running} onClick={() => void start([r.name], null, r.name, false)}>{busy === r.name ? '…' : '↻'}</button>
                            <TrackBell name={r.name} />
                            <button className="icon-btn" title={`Open ${r.name} in the Chart View`} onClick={() => go(`chart/${encodeURIComponent(r.name)}/${dayFor(r.name)}`)}>▤</button>
                          </span>
                        </td>
                        <td data-l="What to do">{c ? <><span className={`vchip ${c.tone}`}>{c.label}</span><small className="muted block">{stageOf(r) ? <b>{stageOf(r)} · </b> : null}{c.say}</small></> : <span className="muted">scan again</span>}</td>
                        <td data-l="Timing">{r.since && TIMING[timingOf(r)] ? <><span className={`vchip ${TIMING[timingOf(r)]!.tone}`} title={TIMING[timingOf(r)]!.say}>{TIMING[timingOf(r)]!.label}</span><small className="muted block num">{r.since.atLeast ? '≥' : ''}{r.since.days} days · {signed(r.since.favPct ?? 0, 1)}% since</small></> : <span className="muted">—</span>}</td>
                        <td className="num" data-l="Price">{price(r.ltp)}</td>
                        <td className="num" data-l="Entry">{price(w?.entry)}</td>
                        <td className="num" data-l="Stop">{price(w?.stop)}</td>
                        <td className="num" data-l="Target">{price(w?.target)}</td>
                        <td className="num" data-l="Its record">{own(r)}</td>
                        <td className="num" data-l="20 days"><span className={tone(r.pctChg20)}>{signed(r.pctChg20, 1)}%</span></td>
                      </tr>
                      {open === r.name && (
                        <tr className="pdetail">
                          <td colSpan={9}>
                            <div className="sw-more">
                              <b>{r.verdict}{r.convictionPct != null ? ` · conviction ${r.convictionPct}%` : ''}</b>
                              <span className="muted">The screener's fuller read, for information. The rating and record above use only the daily price rule, so the two can differ.</span>
                              <PosDetails r={r as unknown as PosRow} day={s.day} />
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {!shown.length && <tr><td colSpan={9} className="muted">{rowsAll.length ? 'No name has this rating. Try another tab.' : 'No rows yet.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="small-note">Records are past results on today's list of names, before costs, and are not a forecast. A name with few past trades tells you little; the two boxes above count far more. Not investment advice.</p>
        </>
      )}
    </div>
  );
}
