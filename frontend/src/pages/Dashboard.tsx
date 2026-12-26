import { leanWord } from '../lib/leanWord';
import { SideStrength } from '../components/SideStrength';
import { useState, type ReactNode } from 'react';
import { NextEvent } from './News';
import { ScoreCard, Signals, Breadth, Futures, Stocks } from './ProBoard';
import { Cues, Yesterday, BigNews, Table } from './DashViews';
import { ALL_MCX, COMMODITIES, INDICES, Instrument, MarketLine, Movers, WatchOut, useBoard } from './NowBoard';
import { useOverview } from './Overview';
import { usePanel } from './TradePanel';
import { IndexSync } from '../components/IndexSync';
import { OiObv } from './OiObv';
import { DecisionDesk } from '../components/DecisionDesk';
import { ReviewStrip, type Step } from '../components/ReviewStrip';
import { Boards } from './Boards';
import { Info } from '../components/Info';
import { DivBars, OiButterfly } from '../components/Charts';
import { api, type ConsensusResult, type LevelProbResult, type OiAnalysis, type ScoreResult } from '../api';
import { asOfQuery, dayFor, nf, nfi, signed, tone } from '../lib/format';
import { usePoll } from '../lib/hooks';
import { useOnDemand } from '../lib/refresh';
import { CommodityGlobalCard, CommodityLevelsCard, CommodityVerdictCard } from './CommodityCards';
import { PositionalCard } from './PositionalCard';
import { ScoreHero, FuturesStrip, FuturesAccuracy, BreadthCard } from './Overview';
import { PriceActionGrid } from './PriceAction';
import { IndexSummary } from './IndexSummary';
import { TrendProbCard, WtcCards } from './BoardCards';
import { PillarsCard, TopTradesCard, ScoreDetailCard } from './TradePanel';
import { BreakoutStrip, FuturesCard, LevelDecisionCard } from './DecisionCards';
import { FinalVerdictCard, LiveContextCard, PredictCard, OutlookCard, OutlookGroup, SignalsCard, SupportResistanceCard, MacroCard, WeightedCard, FearGreedCard, SqueezeCard, CurveCard, OrderFlowCard } from './DashboardPanels';

const NAMES = ['NIFTY 50', 'NIFTY BANK'] as const;
type Name = (typeof NAMES)[number];

interface DeadZoneBand {
  lo: number;
  hi: number;
  loName: string;
  hiName: string;
  text: string;
  broken: { dir: string; at: string } | null;
}
type Cons = ConsensusResult & { deadZoneBand: DeadZoneBand | null };

interface Data {
  cons: Cons | null;
  oi: OiAnalysis | null;
  lp: LevelProbResult | null;
  err: string | null;
}

const PARTS: [keyof ScoreResult['score'], string][] = [
  ['nine_fifteen', '9:15 zone'],
  ['current_trend', 'Price vs levels'],
  ['futures_trend', 'Futures'],
  ['oi_obv', 'OI / OBV'],
  ['max_pain', 'Max pain'],
  ['iv_skew', 'IV skew'],
];

/** One metric = one panel. A new metric is a new Panel in the list below. */
function Panel({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel card">
      <header className="panel-head">
        <h3>{title}</h3><Info k={title} />
        {sub && <span className="muted">{sub}</span>}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

const Wait = ({ what }: { what: string }) => <p className="muted state-note is-loading">Loading {what}…</p>;

function SummaryPanel({ c }: { c: Cons }) {
  const call = c.outcome;
  const t = call.includes('LONG') ? 'up' : call.includes('SHORT') ? 'dn' : 'flat';
  const px = c.score.trend;
  return (
    <Panel title="Summary" sub={c.score.zone ? `9:15 zone ${c.score.zone}` : undefined}>
      <div className="sum">
        <span className={`call big ${t}`}>{leanWord(call)}</span>
        {px && (
          <span className="num sum-px">
            {nf(px.ltp)} <small className={tone(Number(px.change))}>{signed(Number(px.change))}%</small>
          </span>
        )}
      </div>
      <p className="muted">
        score <b className={`num ${tone(c.score.score.total)}`}>{signed(c.score.score.total, 2)}</b> · {c.agree} of {c.voting} signal groups agree{c.thin ? ' (thin)' : ''}
      </p>
      <SideStrength cons={c} />
      {c.deadZoneBand && !c.deadZoneBand.broken && <p className="muted small-note">Dead zone: {c.deadZoneBand.text}</p>}
    </Panel>
  );
}

function ConsensusPanel({ c }: { c: Cons }) {
  return (
    <Panel title="Master consensus" sub={`net ${signed(c.net, 2)}`}>
      <SideStrength cons={c} />
      <DivBars
        dec={1}
        max={3}
        rows={c.rows.map((x) => ({ key: x.label, label: x.label, value: x.dir * x.weight, dim: !x.hasData || x.dir === 0, title: x.note ?? '' }))}
      />
      {c.unavailable.length > 0 && <p className="muted small-note">Not built yet (counted as no data): {c.unavailable.join(', ')}</p>}
    </Panel>
  );
}

function ScorePanel({ s }: { s: ScoreResult }) {
  return (
    <Panel title="Instrument score" sub={signed(s.score.total, 2)}>
      <DivBars
        dec={1}
        rows={PARTS.map(([k, label]) => ({ key: k, label, value: s.score[k], dim: s.missing.includes(k) }))}
      />
      {s.missing.length > 0 && <p className="muted small-note">Not readable: {s.missing.join(', ')}</p>}
      {s.futures && <p className="muted small-note">Futures remark: {s.futures.remark}</p>}
    </Panel>
  );
}

function ProbPanel({ p }: { p: LevelProbResult }) {
  const row = (label: string, v: number | null, cls: string) => (
    <div className="prob-row" key={label}>
      <span>{label}</span>
      <div className="prob-bar">
        <i className={cls} style={{ width: `${v ?? 0}%` }} />
      </div>
      <b className="num">{v ?? '—'}%</b>
    </div>
  );
  return (
    <Panel title="Level probability" sub={p.ok ? `lean ${signed(p.netDir, 2)}` : undefined}>
      {!p.ok ? (
        <p className="muted state-note">Not enough data yet.</p>
      ) : (
        <>
          {row('ASO', p.pASO, 'up')}
          {row('AST', p.pAST, 'up')}
          {row('VIXU', p.pVIXU, 'up')}
          {row('BSO', p.pBSO, 'dn')}
          {row('BST', p.pBST, 'dn')}
          {row('VIXL', p.pVIXL, 'dn')}
          <p className="muted small-note">A live-signal likelihood of reaching each level today, not a fitted probability.</p>
        </>
      )}
    </Panel>
  );
}

function LevelsPanel({ s }: { s: ScoreResult }) {
  const l = s.trend?.levels;
  return (
    <Panel title="9:15 levels" sub={s.zone ?? undefined}>
      {!l ? (
        <p className="muted">Levels not available yet.</p>
      ) : (
        <div className="kv">
          <span>AST</span><b className="num up">{nf(l.ast)}</b>
          <span>ASO</span><b className="num up">{nf(l.aso)}</b>
          <span>Open</span><b className="num">{nf(s.trend!.open)}</b>
          <span>BSO</span><b className="num dn">{nf(l.bso)}</b>
          <span>BST</span><b className="num dn">{nf(l.bst)}</b>
          <span>Price flags</span><b>{s.trend!.trends.join(' ') || '—'}</b>
        </div>
      )}
    </Panel>
  );
}

function OptionsPanel({ o }: { o: OiAnalysis }) {
  return (
    <Panel title="Option chain" sub={o.expiry}>
      <div className="kv">
        <span>PCR / change PCR</span><b className="num">{o.pcr} / {o.chPcr}</b>
        <span>Max pain</span><b className="num">{o.maxPain ? nfi(o.maxPain.maxPainK) : '—'}</b>
        <span>ATM IV</span><b className="num">{o.atmIV != null ? o.atmIV.toFixed(1) : '—'}</b>
        {o.walls.resistance.map((x, i) => (
          <span key={`r${i}`} className="kvrow dn">Call wall R{i + 1}<b className="num">{nfi(x.strike)}</b></span>
        ))}
        {o.walls.support.map((x, i) => (
          <span key={`s${i}`} className="kvrow up">Put wall S{i + 1}<b className="num">{nfi(x.strike)}</b></span>
        ))}
      </div>
      <OiButterfly rows={o.rows.map((r) => ({ strike: Number(r.strike), ce: parseFloat(r.chgCE) || 0, pe: parseFloat(r.chgPE) || 0, atm: r.atm }))} />
    </Panel>
  );
}

function useIndexData(name: string): Data {
  const [d, setD] = useState<Data & { name: string | null }>({ name: null, cons: null, oi: null, lp: null, err: null });
  const day = dayFor(name);
  useOnDemand(async () => {
    const q = `name=${encodeURIComponent(name)}&day=${day}${asOfQuery()}`;
    try {
      const [cons, oi, lp] = await Promise.all([api<Cons>(`/consensus?${q}`), api<OiAnalysis>(`/oi?${q}`).catch(() => null), api<LevelProbResult>(`/levelprob?${q}`).catch(() => null)]);
      setD({ name, cons, oi, lp, err: null });
    } catch (e) {
      setD((x) => ({ ...x, name: x.name, err: e instanceof Error ? e.message : String(e) }));
    }
  }, [name, day]);
  return d.name === name ? d : { cons: null, oi: null, lp: null, err: d.err };
}

function Group({ title, first, children }: { title: string; first?: boolean; children: ReactNode }) {
  return (
    <section className={`pgroup${first ? ' first' : ''}`} aria-label={title}>
      <h3 className="pgroup-title">{title}</h3>
      <div className="pgrid">{children}</div>
    </section>
  );
}

export function IndexPanels({ name, commodity = false, lead }: { name: string; commodity?: boolean; lead?: ReactNode }) {
  const d = useIndexData(name);
  return (
    <div className="panels">
      {!commodity && (
        <h2 className="panels-title">
          Detail <a className="link-chart" href={`#/chart/${encodeURIComponent(name)}`}>Open in Chart View</a>
        </h2>
      )}
      {d.err && <p className="banner err">{d.err}</p>}
      {commodity ? (
        <>
          <div className="mcx-top">
            <div className="mcx-col">{lead}</div>
            <div className="mcx-col"><OutlookCard name={name} /></div>
            <div className="mcx-col">
              <CommodityVerdictCard name={name} />
              {d.lp && <ProbPanel p={d.lp} />}
            </div>
          </div>
          <Group title="Levels">
            <SupportResistanceCard name={name} />
            <CommodityLevelsCard name={name} />
            {d.oi && <OptionsPanel o={d.oi} />}
          </Group>
          <Group title="Signals and flow">
            <SignalsCard name={name} />
            <FuturesCard name={name} />
            <SqueezeCard name={name} />
            <CurveCard name={name} />
            <CommodityGlobalCard name={name} />
            <OrderFlowCard name={name} />
          </Group>
        </>
      ) : (
        <>
          <Group title="Decision" first>
            <div className="pfull"><FinalVerdictCard name={name} /></div>
            <OutlookCard name={name} />
            <LevelDecisionCard name={name} />
            <LiveContextCard name={name} />
          </Group>
          <Group title="Levels">
            <SupportResistanceCard name={name} />
            {d.cons && <LevelsPanel s={d.cons.score} />}
            {d.oi && <OptionsPanel o={d.oi} />}
          </Group>
          <Group title="Signals and flow">
            <SignalsCard name={name} />
            <FuturesCard name={name} />
            <SqueezeCard name={name} />
            <CurveCard name={name} />
            <OrderFlowCard name={name} />
            {d.lp && <ProbPanel p={d.lp} />}
          </Group>
        </>
      )}
      <Group title="Consensus and score">
        {d.cons ? <SummaryPanel c={d.cons} /> : !d.err && <Wait what={name} />}
        {d.cons && <ConsensusPanel c={d.cons} />}
        {d.cons && <ScorePanel s={d.cons.score} />}
      </Group>
    </div>
  );
}

/** A closed group that builds its cards only when opened, so the page stays quick; the open state is remembered. */
function Fold({ id, title, children }: { id: string; title: string; children: () => React.ReactNode }) {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return !!JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}')[id];
    } catch {
      return false;
    }
  });
  return (
    <details id={id} className="pgroup fold dx-fold" open={open} onToggle={(e) => {
      const o = (e.currentTarget as HTMLDetailsElement).open;
      setOpen(o);
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}'), [id]: o }));
      } catch {
        /* not remembered */
      }
    }}>
      <summary>{title}</summary>
      {open && children()}
    </details>
  );
}
const OPEN_KEY = 'groot.dash.open2';
const DETAIL = ['NIFTY 50', 'NIFTY BANK', 'SENSEX', 'GOLDM', 'SILVERM', 'CRUDEOILM'];

function IndexDetail() {
  const [name, setName] = useState('NIFTY 50');
  return (
    <>
      <div className="dx-chips" role="group" aria-label="Which name">
        {DETAIL.map((n) => <button key={n} className={`chip ${name === n ? 'on' : ''}`} onClick={() => setName(n)}>{n}</button>)}
      </div>
      <IndexPanels key={name} name={name} commodity={!/NIFTY|SENSEX/.test(name)} />
    </>
  );
}

function Cards() {
  const b = useBoard(['GIFT NIFTY', ...INDICES, ...ALL_MCX]);
  return (
    <>
      <div className="nb-cards">{[...INDICES, ...ALL_MCX].map((n) => <Instrument key={n} name={n} line={b.lines[n]} />)}</div>
      <Table b={b} />
    </>
  );
}

/** One page: prices first, then the calls, what supports them, the morning reading, and the detail folded away. */
export function Dashboard() {
  const b = useBoard(['GIFT NIFTY', ...INDICES, ...COMMODITIES]);
  const o = useOverview().data;
  const p = usePanel().data;
  const names = b.mcxFirst ? [...COMMODITIES, ...INDICES] : [...INDICES, ...COMMODITIES];
  const score = o?.market.score;
  const dir = o?.scoreboard.dir ?? 0;
  const sign = (v: number, at = 0): Step['tone'] => (v > at ? 'up' : v < -at ? 'dn' : 'warn');
  const steps: Step[] = [
    { id: 's-decide', label: 'Decide', tone: 'none', tip: 'The call, plan and levels for each name' },
    { id: 's-prices', label: 'Prices', tone: b.head.tone === 'up' ? 'up' : b.head.tone === 'dn' ? 'dn' : 'warn', tip: b.head.title },
    { id: 's-score', label: 'Score', tone: score == null ? 'none' : sign(score, 4), tip: score == null ? 'Not read yet' : `Market score ${score}` },
    { id: 's-support', label: 'Support', tone: b.up + b.down ? sign((b.up - b.down) / (b.up + b.down), 0.2) : 'none', tip: `${b.up} stocks up, ${b.down} down` },
    { id: 's-futures', label: 'Futures', tone: o ? sign(dir) : 'none', tip: 'Scoreboard direction' },
    { id: 's-trade', label: 'Trade plans', tone: 'none', tip: 'Probable trades and the 9:15 prediction' },
    { id: 's-world', label: 'World and news', tone: 'none', tip: 'Global cues, headlines, macro' },
    { id: 's-more', label: 'Detail', tone: 'none', tip: 'Everything else' },
  ];
  return (
    <div className="dash dx">
      <ReviewStrip steps={steps} />
      <MarketLine b={b} />
      <NextEvent />

      <div id="s-prices"><PriceActionGrid /></div>

      <h3 className="pb-h" id="s-decide">Decide</h3>
      <DecisionDesk names={b.mcxFirst ? COMMODITIES : INDICES} />
      <div id="s-score" className="dgrid">
        <div className="dgrid-score"><ScoreCard o={o} panel={p} /></div>
        <div className="dgrid-signals"><Signals names={names} lines={b.lines} /></div>
        <div className="dgrid-watch"><WatchOut vix={b.vix} /></div>
      </div>

      <h3 className="pb-h" id="s-support">Is the move supported?</h3>
      <div className="pb-row">
        <Breadth o={o} />
        <Futures o={o} />
        <Movers heat={b.heat.data} lines={b.lines} err={b.heat.err} />
      </div>
      <IndexSync />
      <div className="pb-row two" id="s-futures"><BreadthCard /><BreakoutStrip /></div>
      <FuturesStrip />

      <h3 className="pb-h" id="s-trade">Trade plans</h3>
      <div className="pb-row plan">
        <OutlookGroup names={b.mcxFirst ? [...ALL_MCX, ...INDICES] : [...INDICES, ...ALL_MCX]} />
        <PredictCard />
      </div>

      <h3 className="pb-h" id="s-world">World and news</h3>
      <div className="pb-row">
        <Cues b={b} />
        <Yesterday b={b} />
        <BigNews />
      </div>
      <div className="pb-row two"><MacroCard /><FearGreedCard /></div>

      <h3 className="pb-h" id="s-more">Detail</h3>
      <Fold id="name" title="One name in full: verdict, levels, option chain, consensus">{() => <IndexDetail />}</Fold>
      <Fold id="indices" title="Indices and trend probability">{() => <div className="dash-stack"><IndexSummary /><TrendProbCard /></div>}</Fold>
      <Fold id="score" title="Score, pillars and stocks">{() => <div className="dash-stack"><ScoreHero /><div className="pb-row dd"><PillarsCard /><TopTradesCard /><ScoreDetailCard compact /></div><Stocks p={p} /></div>}</Fold>
      <Fold id="rel" title="Futures accuracy and weighted confirmation">{() => <><div className="pb-row two dd"><FuturesAccuracy /><WeightedCard /></div><WtcCards /></>}</Fold>
      <Fold id="oi" title="OI / OBV: indices and weighted stocks">{() => <OiObv />}</Fold>
      <Fold id="pos" title="Positional screener">{() => <PositionalCard />}</Fold>
      <Fold id="boards" title="All names side by side: consensus, level probability, squeezes">{() => <Boards />}</Fold>
      <Fold id="cards" title="Card for every name, and the compact table">{() => <Cards />}</Fold>
      <p className="small-note">Each index call is the one Chart View shows; the market score is a separate, wider reading. Rules of thumb, not tested and not a forecast. Nothing here places an order.</p>
    </div>
  );
}
