import { leanWord } from '../lib/leanWord';
import { Gauge } from '../components/Gauge';
import { asOfQuery, nf, signed, tone } from '../lib/format';
import { marketAgreement } from '../lib/now';
import { dayFor } from '../lib/format';
import type { ConsensusResult, LevelProbResult } from '../api';
import { Card, Loading, OutlookGroup, PredictCard, q, useLive } from './DashboardPanels';
import { useOverview, type Ov } from './Overview';
import { IndexSync } from '../components/IndexSync';
import { ScoreDetailCard, usePanel, type Panel } from './TradePanel';
import { Sparkline } from '../components/Sparkline';
import { whatChanges } from '../lib/now';
import { ALL_MCX, COMMODITIES, INDICES, MarketLine, Movers, WatchOut, label, useBoard, useRead, type Line } from './NowBoard';

const toneOf = (s: string): string => (/WAIT|SIDEWAYS|NO TRADE/.test(s) ? 'flat' : /BUY|LONG/.test(s) ? 'up' : /SELL|SHORT/.test(s) ? 'dn' : 'flat');
const words = (r: string): string => r.replace('SHOT_', 'SHORT_').replace(/_/g, ' ').toLowerCase();

/** One headline number: price, today's move, the call, the day's line and where price sits in the day's range. */
function Tile({ name, line }: { name: string; line?: Line }) {
  const { price, chg, call, t } = useRead(name, line);
  const lo = line?.closes.length ? Math.min(...line.closes) : null;
  const hi = line?.closes.length ? Math.max(...line.closes) : null;
  const pos = lo != null && hi != null && price != null && hi > lo ? Math.max(0, Math.min(100, ((price - lo) / (hi - lo)) * 100)) : null;
  return (
    <a className={`kpi ${t}`} href={`#/chart/${encodeURIComponent(name)}`} title="Open in Chart View">
      <span className="kpi-top"><b>{label(name)}</b><span className={`call ${t}`}>{call ? leanWord(call) : '…'}</span></span>
      <span className="kpi-val num">{price != null ? nf(price) : '—'}</span>
      <span className={`kpi-chg num ${chg == null ? '' : tone(chg)}`}>{chg != null ? `${signed(chg)}%` : 'no change read'}</span>
      <Sparkline values={line?.closes ?? []} base={line?.prev ?? undefined} tone={chg == null || chg >= 0 ? 'up' : 'dn'} height={34} />
      {pos != null && <span className="kpi-range num" title="Where price sits between the day's lowest and highest close"><i><b style={{ left: `${pos}%` }} /></i><small>{nf(lo!)}</small><small>{nf(hi!)}</small></span>}
    </a>
  );
}

/** One row of the signals table: the same call and levels Chart View shows. */
function SignalRow({ name, line }: { name: string; line?: Line }) {
  const { c, call, t, plan, near, why, f } = useRead(name, line);
  const lp = useLive<LevelProbResult>(`/levelprob?${q(name)}`, 120000).data;
  const lx = useLive<{ status: string; reason?: string }>(`/livecontext?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 120000).data;
  const status = lx && !lx.reason ? lx.status : null;
  const remark = c?.score.futures?.remark;
  const changes = c ? whatChanges({ call, band: c.deadZoneBand, res: near.res, sup: near.sup, stop: plan?.stop ?? null }, f) : '';
  const reasons = why ? [why.up && `Up: ${why.up}`, why.dn && `Down: ${why.dn}`].filter(Boolean).join('. ') : '';
  return (
    <tr title={[reasons, changes && `Changes if ${changes}`].filter(Boolean).join('\n')}>
      <th scope="row"><a href={`#/chart/${encodeURIComponent(name)}`}>{label(name)}</a>{c?.score.zone && <small>9:15 {c.score.zone}</small>}</th>
      <td><span className={`call ${t}`}>{call || '…'}</span>{c && <small>{c.agree} of {c.voting} agree</small>}</td>
      <td className="num">{plan ? <><small>{plan.long ? 'buy near' : 'sell near'}</small>{f(plan.entryPx)}</> : '—'}</td>
      <td className="num dn">{plan ? f(plan.stop) : '—'}</td>
      <td className="num up">{plan?.t1 ? f(plan.t1.price) : '—'}</td>
      <td className="num wide">{near.sup != null ? f(near.sup) : '—'}</td>
      <td className="num wide">{near.res != null ? f(near.res) : '—'}</td>
      <td className="wide">{remark ? words(remark) : '—'}{status === 'STALE' ? <small className="dn">price against the morning view</small> : status === 'WEAKENING' ? <small className="warn-note">morning view weakening</small> : null}</td>
      <td className="num wide">{lp?.ok ? <><span className="up">{lp.pASO ?? '—'}%</span> / <span className="dn">{lp.pBSO ?? '—'}%</span></> : '—'}</td>
    </tr>
  );
}

export function Signals({ names, lines }: { names: string[]; lines: Record<string, Line> }) {
  return (
    <Card title="Signals and levels" sub="point at a row for the reasons and what would change it">
      <div className="rp-scroll">
        <table className="sig-table">
          <thead><tr><th>Name</th><th>Call</th><th>Entry</th><th>Stop</th><th>Target</th><th className="wide">Support</th><th className="wide">Resistance</th><th className="wide">Futures</th><th className="wide" title="Live-signal likelihood of reaching the level today, not a fitted probability">Chance ASO / BSO</th></tr></thead>
          <tbody>{names.map((n) => <SignalRow key={n} name={n} line={lines[n]} />)}</tbody>
        </table>
      </div>
    </Card>
  );
}

export function ScoreCard({ o, panel }: { o: Ov | null; panel: Panel | null }) {
  const calls = INDICES.map((n) => ({ name: n, d: useLive<ConsensusResult>(`/consensus?${q(n)}`).data })).map((x) => ({ name: label(x.name), call: x.d?.outcome ?? '' }));
  if (!o) return <Card title="Market score"><Loading what="the market (the first read of the day can take a few minutes)" err={null} /></Card>;
  const { market: m, scoreboard: s } = o;
  const agree = marketAgreement(m.signal, calls);
  const hist = panel?.history ?? [];
  const first = hist[0];
  const moved = first && hist.length > 1 ? m.score - first.score : null;
  return (
    <section className="card pb-score" aria-label="Market score">
      <div className="pb-gauge">
        <Gauge value={m.score} label={m.signal} />
        <div className="num pb-num">{signed(m.score, 2)}</div>
        <span className={`call ${toneOf(m.signal)}`}>{m.signal}</span>
      </div>
      <div className="pb-why">
        <p className={`pb-agree ${agree.tone}`}>{agree.text}</p>
        <p className="small-note">{m.reason}</p>
        {moved != null && <p className="small-note num">Since {first!.t} the score has {Math.abs(moved) < 0.5 ? 'barely moved' : moved > 0 ? 'risen' : 'fallen'} ({signed(moved, 1)}).</p>}
        {s.dominant && <p className="small-note warn-note">One-sided: {s.dominant.label} is {s.dominant.share}% of this score.</p>}
      </div>
      <ul className="board" aria-label={`What makes up the score, confidence ${s.confidence} percent`}>
        {s.groups.map((g) => {
          const w = Math.min(100, (Math.abs(g.sum) / g.cap) * 100);
          return (
            <li key={g.key} className={g.lead}>
              <span className="b-label">{g.label}</span>
              <span className="b-track"><i className={g.sum >= 0 ? 'up' : 'dn'} style={{ width: `${w / 2}%`, [g.sum >= 0 ? 'left' : 'right']: '50%' }} /></span>
              <b className={`num ${tone(g.sum)}`}>{signed(g.sum, 1)}</b>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Breadth({ o }: { o: Ov | null }) {
  if (!o) return <Card title="Breadth"><Loading what="the breadth" err={null} /></Card>;
  const m = o.market;
  const bar = (up: number, dn: number) => {
    const t = up + dn;
    return <span className="pb-bar" role="img" aria-label={`${up} up, ${dn} down`}><i className="up" style={{ width: `${t ? (up / t) * 100 : 0}%` }} /><i className="dn" style={{ width: `${t ? (dn / t) * 100 : 0}%` }} /></span>;
  };
  const rows = [['NIFTY 50', m.adCounts.nifty, m.breakout.nifty, m.adWeighted.nifty], ['BANK NIFTY', m.adCounts.bank, m.breakout.bank, m.adWeighted.bank], ['All F&O', m.adCounts.all, m.breakout.all, null]] as const;
  return (
    <Card title="Breadth" sub="how many are with the move">
      <div className="rp-scroll">
        <table className="rp-table num pb-breadth">
          <thead><tr><th>Group</th><th>9:15 up / down</th><th>Now above / below levels</th><th>Weight up</th></tr></thead>
          <tbody>
            {rows.map(([n, ad, bo, wt]) => (
              <tr key={n}>
                <td><b>{n}</b></td>
                <td><span className="up">{bo.up}</span> / <span className="dn">{bo.dn}</span>{bar(bo.up, bo.dn)}</td>
                <td><span className="up">{ad.a}</span> / <span className="dn">{ad.d}</span>{bar(ad.a, ad.d)}</td>
                <td>{wt ? <span className={wt.up >= wt.dn ? 'up' : 'dn'}>{wt.up}%</span> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {m.coverage && m.coverage.adUniverse > 0 && m.coverage.adStocks < m.coverage.adUniverse * 0.8 && <p className="small-note warn-note">Only {m.coverage.adStocks} of {m.coverage.adUniverse} stocks could be read, so these counts and the score are incomplete.</p>}
    </Card>
  );
}

export function Futures({ o }: { o: Ov | null }) {
  return (
    <Card title="Futures" sub="what price and open interest say">
      {!o ? <Loading what="the futures" err={null} /> : (
        <ul className="pb-fut">
          {o.strip.map((r) => (
            <li key={r.name}>
              <a href={`#/chart/${encodeURIComponent(r.name)}`}>{label(r.name)}</a>
              <span className={`call ${r.dir > 0 ? 'up' : r.dir < 0 ? 'dn' : 'flat'}`}>{r.remark ? words(r.remark) : '—'}</span>
              <span className="num muted" title="Futures minus spot">{r.premium == null ? '' : `premium ${signed(r.premium, 1)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function Stocks({ p }: { p: Panel | null }) {
  return (
    <Card title="Stocks worth a look" sub={p ? (p.indexDir > 0 ? 'with bullish index futures' : p.indexDir < 0 ? 'with bearish index futures' : 'index futures neutral') : undefined}>
      {!p ? <Loading what="the stocks" err={null} /> : !p.top.length ? <p className="muted state-note">No heavyweight lines up with the index futures right now.</p> : (
        <ul className="tt-list">
          {p.top.slice(0, 5).map((t) => (
            <li key={t.name} className={t.score > 0 ? 'up' : 'dn'}>
              <a href={`#/chart/${encodeURIComponent(t.name)}`}><b>{t.name}</b></a>
              {t.strong && <span className={`tag ${t.score > 0 ? 'up' : 'dn'}`}>STRONG</span>}
              <span className={`num score-chip ${tone(t.score)}`}>{signed(t.score, 1)}</span>
              <span className={`num ${tone(t.change)}`}>{signed(t.change, 2)}%</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The main dashboard: the market's side, each index in full, who confirms it, and what to be careful of. */
export function ProBoard() {
  const b = useBoard([...INDICES, ...COMMODITIES]);
  const o = useOverview().data;
  const p = usePanel().data;
  const main = b.mcxFirst ? COMMODITIES : INDICES;
  const rest = b.mcxFirst ? INDICES : COMMODITIES;
  return (
    <div className="nowboard">
      <MarketLine b={b} />
      <div className="kpi-strip" aria-label="Prices">{[...main, ...rest].map((n) => <Tile key={n} name={n} line={b.lines[n]} />)}</div>
      <div className="dgrid">
        <div className="dgrid-score"><ScoreCard o={o} panel={p} /></div>
        <div className="dgrid-signals"><Signals names={[...main, ...rest]} lines={b.lines} /></div>
        <div className="dgrid-watch"><WatchOut vix={b.vix} /></div>
      </div>
      <h3 className="pb-h">Is the move supported?</h3>
      <div className="pb-row">
        <Breadth o={o} />
        <Futures o={o} />
        <Movers heat={b.heat.data} lines={b.lines} err={b.heat.err} />
      </div>
      <h3 className="pb-h">The trade</h3>
      <IndexSync />
      <div className="pb-row plan">
        <OutlookGroup names={b.mcxFirst ? [...ALL_MCX, ...INDICES] : [...INDICES, ...ALL_MCX]} />
        <PredictCard />
      </div>
      <h3 className="pb-h">Behind the score</h3>
      <div className="pb-row two">
        <ScoreDetailCard compact />
        <Stocks p={p} />
      </div>
      <p className="small-note">Each index call is the one Chart View shows; the market score is a separate, wider reading. Rules of thumb, not tested and not a forecast. Nothing here places an order.</p>
    </div>
  );
}
