import { useMemo, useState } from 'react';
import { SideStrength } from '../components/SideStrength';
import { SizeCard } from '../components/Insights';
import { useAnswer } from '../lib/entryStore';
import { planOver, ZONE_SHARE } from '../lib/entryCheck';
import { evaluate, minutesToClose, stageName, stageOf, type Rule, type Verdict } from '../lib/rules';
import { nf, nfi, signed, tone } from '../lib/format';
import { IndicesBottom, type DayJournal } from '../components/IndicesBottom';
import { ChainTab } from '../components/ChainTab';
import { FutTab, OiTab } from '../components/DetailTabs';
import { ChartPage, LAYERS_KEY, type Layers } from './ChartPage';
import { PositionalTab } from './ChartView';
import { FinalVerdictCard, LiveContextCard, OrderFlowCard, PredictCard, SignalsCard, SqueezeCard, CurveCard, SupportResistanceCard, q, useLive, type Outlook } from './DashboardPanels';
import { CommodityGlobalCard, CommodityLevelsCard, CommodityVerdictCard } from './CommodityCards';
import { IndexSync } from '../components/IndexSync';
import { COMMODITIES, INDICES, change, label, useLines, type Line } from './NowBoard';

const STANDARD: Layers = { levels: true, walls: true, flow: false, range: true, dead: true, zones: true, trade: true, prob: true, react: true, fut: false, score: false, events: false, futpanel: false };
const UNDERLYING: Record<string, string> = { 'NIFTY 50': 'NIFTY', 'NIFTY BANK': 'BANKNIFTY', SENSEX: 'SENSEX' };
const MODE_KEY = 'groot.indices.mode';

type Cons = { outcome: string; agree: number; voting: number; deadZoneBand: { broken: unknown } | null; score?: { score: { total: number } } } & Record<string, unknown>;
interface FocusRes { rows: { tone: string }[] }
interface Expiries { today: string; indices: { name: string; options: { expiry: string }[] }[] }
interface Ev { untilMin: number; india: { level: string } }

const call = (c: string): 'up' | 'dn' | 'flat' => (/LONG/.test(c) ? 'up' : /SHORT/.test(c) ? 'dn' : 'flat');
const px = (n: number): string => (Math.abs(n) < 1000 ? n.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : nfi(Math.round(n)));
const hm = (ms: number): string => new Date(ms + 19800000).toISOString().slice(11, 16);

/** everything one index needs, read once and shared by every row */
function useIdx(name: string, line: Line | undefined) {
  const cons = useLive<Cons>(`/consensus?${q(name)}`).data;
  const out = useLive<Outlook>(`/outlook?${q(name)}`).data;
  const daily = useLive<{ trend: { verdict: string } | null }>(`/insight/daily?${q(name)}`, 300000).data;
  const focus = useLive<FocusRes>(`/focus?${q(name)}`, 60000).data;
  const answer = useAnswer(name);
  return { name, cons, plan: out?.ok ? out.plan : null, stage: stageOf(daily?.trend?.verdict), red: focus ? focus.rows.filter((r) => r.tone === 'bad').length : null, answer, price: line?.ltp ?? out?.spot ?? null, chg: change(line) };
}
type Idx = ReturnType<typeof useIdx>;

function Cell({ ix, sel, children, cls = '' }: { ix: number; sel: number; children: React.ReactNode; cls?: string }) {
  return <div className={`ix-cell ${cls}${ix === sel ? ' sel' : ''}`} data-ix={ix}>{children}</div>;
}

function Card({ d, on, onPick }: { d: Idx; on: boolean; onPick: () => void }) {
  const c = d.cons?.outcome ?? '';
  const total = d.cons?.score?.score.total;
  return (
    <button type="button" className={`ix-card ${call(c)}${on ? ' on' : ''}`} onClick={onPick} aria-pressed={on}>
      <span className="ix-name">{label(d.name)}</span>
      <span className="ix-px num">{d.price != null ? nf(d.price) : '—'} {d.chg != null && <i className={tone(d.chg)}>{signed(d.chg)}%</i>}</span>
      <span className={`call ${call(c)}`}>{c || 'reading…'}</span>
      <SideStrength cons={d.cons} compact />
      <small className="muted">{d.stage ? stageName(d.stage) : 'no stage'}{total != null ? ` · score ${signed(total, 1)}` : ''}</small>
    </button>
  );
}

function VerdictBox({ v }: { v: Verdict | null }) {
  if (!v) return <p className="muted small-note">Reading the rules…</p>;
  return <div className={`ix-verdict ${v.tone}`}><b>{v.title}</b><span>{v.text}</span></div>;
}

const WORD: Record<string, string> = { pass: 'Pass', fail: 'Fail', warn: 'Warn', na: 'n/a' };
function Gate({ rules }: { rules: Rule[] }) {
  const [all, setAll] = useState(false);
  const n = (st: string): number => rules.filter((r) => r.status === st).length;
  const shown = all ? rules : rules.filter((r) => r.status === 'fail' || r.status === 'warn');
  return (
    <div className="ix-gate" aria-label="Rules">
      <p className="ix-gate-sum" role="status">
        <b className="up">{n('pass')} pass</b>
        {n('fail') > 0 && <b className="dn">{n('fail')} fail</b>}
        {n('warn') > 0 && <b className="warn">{n('warn')} warn</b>}
        {n('na') > 0 && <span className="muted">{n('na')} not read</span>}
        <button type="button" className="link-btn" onClick={() => setAll(!all)}>{all ? 'Hide passed' : 'Show all'}</button>
      </p>
      {shown.length > 0 && (
        <ul>
          {shown.map((r) => <li key={r.id} title={r.text}><i className={`ix-dot ${r.status}`} aria-hidden="true" /><b className={`ix-st ${r.status}`}>{WORD[r.status]}</b><span>{r.label}</span><small className="muted">{r.text}</small></li>)}
        </ul>
      )}
    </div>
  );
}

function Ticket({ d, active }: { d: Idx; active: boolean }) {
  const p = d.plan;
  if (!p) return <p className="muted small-note">No plan yet. A plan needs the option chain and a clear direction.</p>;
  const dir = p.long ? 1 : -1;
  let status = '';
  if (d.price != null) {
    const over = planOver({ long: p.long, price: d.price, stop: p.stop, t1: p.t1?.price ?? null });
    const away = (d.price - p.entryPx) * dir;
    status = over || (away > Math.abs(p.entryPx - p.stop) * ZONE_SHARE ? `waiting: price must come ${p.long ? 'down' : 'up'} to ${px(p.entryPx)} (${px(away)} away)` : 'price is in the entry zone');
  }
  return (
    <div className={`ix-ticket${active ? '' : ' idle'}`}>
      <p className="ix-side"><b className={p.long ? 'up' : 'dn'}>{p.long ? 'LONG' : 'SHORT'}</b>{!active && <small className="muted"> not active: the call is not {p.long ? 'GO LONG' : 'GO SHORT'}</small>}{p.held?.since ? <small className="muted"> · made {hm(p.held.since)}</small> : null}</p>
      {status && <p className="ix-status">{status}</p>}
      <dl className="ix-nums num">
        <div><dt>Entry</dt><dd>{px(p.entryPx)}</dd></div>
        <div><dt>Exit (stop)</dt><dd className="dn">{px(p.stop)}</dd></div>
        <div><dt>Target 1</dt><dd className="up">{p.t1 ? px(p.t1.price) : '—'}</dd></div>
        <div><dt>Target 2</dt><dd className="up">{p.t2 ? px(p.t2.price) : '—'}</dd></div>
        <div><dt>R:R</dt><dd>{p.rr != null ? p.rr.toFixed(1) : '—'}</dd></div>
      </dl>
      <SizeCard name={d.name} />
    </div>
  );
}

const Chart = ({ name, dark, go, layers, onActive }: { name: string; dark: boolean; go: (p: string) => void; layers: Layers; onActive: () => void }) => (
  <div className="chartview compact simple ix-chart">
    <ChartPage name={name} day={null} go={go} dark={dark} embedded showOi={false} layersIn={layers} onActive={onActive} />
  </div>
);

/** the rows under the chart: what stands behind the verdict, one component per row, each reading the cached data of its index */
const MORE_COMMON: [string, (name: string) => React.ReactNode][] = [
  ['Levels', (n) => <SupportResistanceCard name={n} />],
  ['Futures', (n) => <FutTab name={n} />],
  ['OI and OBV', (n) => <OiTab name={n} />],
  ['Signals', (n) => <SignalsCard name={n} />],
  ['Option chain', (n) => <ChainTab name={n} />],
  ['Daily view', (n) => <PositionalTab name={n} />],
  ['Squeeze', (n) => <SqueezeCard name={n} />],
  ['Curve', (n) => <CurveCard name={n} />],
  ['Order flow', (n) => <OrderFlowCard name={n} />],
];
/** the dashboard cards worth having beside the rows: the final verdict and live context for the indices, the commodity verdict, levels and global context for the commodities */
const moreFor = (mcx: boolean): [string, (name: string) => React.ReactNode][] => mcx
  ? [['Commodity verdict', (n) => <CommodityVerdictCard name={n} />], ['Global context', (n) => <CommodityGlobalCard name={n} />], ['Commodity levels', (n) => <CommodityLevelsCard name={n} />], ...MORE_COMMON]
  : [...MORE_COMMON, ['Final verdict', (n) => <FinalVerdictCard name={n} />], ['Live context', (n) => <LiveContextCard name={n} />]];

/** One page to decide an entry on NIFTY 50, BANK NIFTY and SENSEX: the call, the rulebook as live checks, the ticket and the chart. Step 1 of the page; it reads, it never places an order. */
export function Indices({ go, dark, commodities = false }: { go: (p: string) => void; dark: boolean; commodities?: boolean }) {
  const NAMES = commodities ? COMMODITIES : INDICES;
  const MORE = moreFor(commodities);
  const [sel, setSel] = useState(0);
  const [mode, setModeS] = useState<'compare' | 'focus'>(() => (localStorage.getItem(MODE_KEY) === 'focus' ? 'focus' : 'compare'));
  const setMode = (m: 'compare' | 'focus'): void => { setModeS(m); try { localStorage.setItem(MODE_KEY, m); } catch { /* not saved */ } };
  const layers = useMemo<Layers>(() => { try { return { ...STANDARD, ...(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? '{}') as Partial<Layers>) }; } catch { return STANDARD; } }, []);
  const lines = useLines(NAMES);
  const d = [useIdx(NAMES[0]!, lines[NAMES[0]!]), useIdx(NAMES[1]!, lines[NAMES[1]!]), useIdx(NAMES[2]!, lines[NAMES[2]!])];
  const ex = useLive<Expiries>('/data/expiries', 3600000).data;
  const ev = useLive<{ items: Ev[] }>('/news/events', 300000).data;
  const evMin = (ev?.items ?? []).filter((e) => e.india.level === 'HIGH' && e.untilMin > -30).map((e) => e.untilMin).sort((a, b) => a - b)[0] ?? null;
  const jr = useLive<DayJournal>('/journal', 60000).data;
  const mtc = minutesToClose(Date.now(), commodities);
  const res = d.map((x, i) => {
    const under = commodities ? x.name : UNDERLYING[x.name]!;
    const row = ex?.indices.find((r) => r.name === under);
    const other = d[i === 1 ? 0 : i === 0 ? 1 : 0]!;
    return evaluate({
      name: x.name, call: x.cons?.outcome ?? '',
      expiryToday: ex && row ? row.options.some((c) => c.expiry === ex.today) : null,
      minToClose: mtc, plan: x.plan, checks: x.answer?.checks ?? null, deadZone: !!x.cons?.deadZoneBand && !x.cons.deadZoneBand.broken && /dead zone/i.test(x.cons.outcome),
      redGates: x.red, other: !commodities && other.cons ? { name: label(other.name), call: other.cons.outcome } : null, eventInMin: evMin, stage: x.stage || null,
      day: jr ? { pnl: jr.guard.pnl, trades: jr.guard.trades, maxLoss: jr.guard.maxDailyLoss, maxTrades: jr.guard.maxTrades } : null,
    });
  });
  const calls = d.map((x) => call(x.cons?.outcome ?? ''));
  const dirs = new Set(calls.filter((c) => c !== 'flat'));
  const agreement = commodities ? 'Each commodity is read on its own: they do not have to agree.' : !d.every((x) => x.cons) ? 'Reading the calls…' : dirs.size > 1 ? 'The indices disagree: ' + d.map((x, i) => `${label(x.name)} ${calls[i] === 'up' ? 'long' : calls[i] === 'dn' ? 'short' : 'no direction'}`).join(', ') : dirs.size === 1 ? `All indices with a direction point ${[...dirs][0] === 'up' ? 'long' : 'short'}.` : 'No index has a direction.';
  const active = (i: number): boolean => { const p = d[i]!.plan; const c = calls[i]!; return !!p && ((p.long && c === 'up') || (!p.long && c === 'dn')); };
  const rows: [string, (i: number) => React.ReactNode][] = [
    ['Index', (i) => <Card d={d[i]!} on={i === sel} onPick={() => setSel(i)} />],
    ['Verdict', (i) => <VerdictBox v={res[i]!.verdict} />],
    ['Rules gate', (i) => <Gate rules={res[i]!.rules} />],
    ['Ticket', (i) => <Ticket d={d[i]!} active={active(i)} />],
    ['Chart', (i) => <Chart name={d[i]!.name} dark={dark} go={go} layers={layers} onActive={() => setSel(i)} />],
    ...MORE.map(([title, fn]): [string, (i: number) => React.ReactNode] => [title, (i) => fn(d[i]!.name)]),
  ];
  const lower = new Set(MORE.map((m) => m[0]));
  return (
    <div className="page indices">
      <header className="ix-top">
        <h1>{commodities ? 'Commodities' : 'Indices'}</h1>
        <span className="seg" role="group" aria-label="View">
          <button type="button" className={mode === 'compare' ? 'on' : ''} onClick={() => setMode('compare')} title="The three indices side by side">Compare</button>
          <button type="button" className={mode === 'focus' ? 'on' : ''} onClick={() => setMode('focus')} title="One index large">Focus</button>
        </span>
        <span className="ix-agree" role="status">{agreement}</span>
        {evMin != null && evMin >= -15 && evMin <= 240 && <span className="ix-agree warn">HIGH-impact event in {evMin < 60 ? `${Math.max(evMin, 0)} min` : `${Math.round(evMin / 60)} h`}</span>}
      </header>
      {!commodities && (
        <details className="ix-extra-d" open={window.innerWidth > 900}>
          <summary>Index sync and the 9:15 plan</summary>
          <div className="ix-extra"><IndexSync /><PredictCard /></div>
        </details>
      )}
      <div className="ix-pick" role="group" aria-label="Index">
        {d.map((x, i) => <button key={x.name} type="button" className={i === sel ? 'on' : ''} onClick={() => setSel(i)}>{label(x.name)}</button>)}
      </div>

      {mode === 'compare' ? (
        <div className="ix-grid">
          {rows.map(([name, render]) => (
            <div key={name} className={`ix-row r-${name.replace(/\W/g, '').toLowerCase()}${lower.has(name) ? ' more' : ''}`}>
              <div className="ix-label">{name}</div>
              {d.map((x, i) => <Cell key={x.name} ix={i} sel={sel}>{render(i)}</Cell>)}
            </div>
          ))}
        </div>
      ) : (
        <div className="ix-focus">
          <div className="ix-strip">{d.map((x, i) => <Card key={x.name} d={x} on={i === sel} onPick={() => setSel(i)} />)}</div>
          <div className="ix-two">
            <div className="ix-bigchart"><Chart key={d[sel]!.name} name={d[sel]!.name} dark={dark} go={go} layers={layers} onActive={() => undefined} /></div>
            <aside className="ix-side">
              <VerdictBox v={res[sel]!.verdict} />
              <h3 className="ix-h">Ticket</h3>
              <Ticket d={d[sel]!} active={active(sel)} />
              <h3 className="ix-h">Rules gate</h3>
              <Gate rules={res[sel]!.rules} />
            </aside>
          </div>
          <div className="ix-lower">
            {MORE.map(([title, fn]) => <section key={title} className="ix-more"><h3 className="ix-h">{title}</h3>{fn(d[sel]!.name)}</section>)}
          </div>
        </div>
      )}
      <IndicesBottom names={NAMES} commodities={commodities} journal={jr ?? null} />
      <p className="small-note muted">Rule-based and not back-tested. This page reads the market and never places an order. The rules are the ones in the Trading rules help topics.</p>
    </div>
  );
}
