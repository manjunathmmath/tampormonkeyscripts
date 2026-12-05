import { Gauge } from '../components/Gauge';
import { asOfQuery, nf, signed, tone } from '../lib/format';
import { marketAgreement } from '../lib/now';
import { dayFor } from '../lib/format';
import type { ConsensusResult, LevelProbResult } from '../api';
import { Card, Loading, OutlookGroup, PredictCard, q, useLive } from './DashboardPanels';
import { useOverview, type Ov } from './Overview';
import { IndexSync } from '../components/IndexSync';
import { ScoreDetailCard, usePanel, type Panel } from './TradePanel';
import { ALL_MCX, COMMODITIES, INDICES, Instrument, MarketLine, Movers, Row, WatchOut, label, useBoard, type Line } from './NowBoard';

const toneOf = (s: string): string => (/WAIT|SIDEWAYS|NO TRADE/.test(s) ? 'flat' : /BUY|LONG/.test(s) ? 'up' : /SELL|SHORT/.test(s) ? 'dn' : 'flat');
const words = (r: string): string => r.replace('SHOT_', 'SHORT_').replace(/_/g, ' ').toLowerCase();

/** The extra reads under an index card: where the 9:15 candle closed, the futures, whether the morning view still holds, and the day's range. */
function Extra({ name, line }: { name: string; line?: Line }) {
  const c = useLive<ConsensusResult>(`/consensus?${q(name)}`).data;
  const lx = useLive<{ status: string; reason?: string }>(`/livecontext?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 120000).data;
  const lp = useLive<LevelProbResult>(`/levelprob?${q(name)}`, 120000).data;
  const lo = line?.closes.length ? Math.min(...line.closes) : null;
  const hi = line?.closes.length ? Math.max(...line.closes) : null;
  const pos = lo != null && hi != null && line?.ltp != null && hi > lo ? ((line.ltp - lo) / (hi - lo)) * 100 : null;
  const status = lx && !lx.reason ? lx.status : null;
  const remark = c?.score.futures?.remark;
  return (
    <div className="pb-extra">
      <div className="pb-tags">
        {c?.score.zone && <span className="pill" title="Where the 9:15 candle closed">9:15 {c.score.zone}</span>}
        {remark && <span className="pill" title="What the futures price and open interest read as">Futures: {words(remark)}</span>}
        {status === 'STALE' && <span className="pill bad" title="The direction read this morning no longer fits what price is doing now">Price turned against the morning view</span>}
        {status === 'WEAKENING' && <span className="pill warn">Morning view weakening</span>}
        {status === 'VALID' && <span className="pill ok">Morning view holds</span>}
      </div>
      {lp?.ok && <p className="small-note num" title="A live-signal likelihood, not a fitted probability">Chance today: <b className="up">ASO {lp.pASO ?? '—'}%</b> · <b className="dn">BSO {lp.pBSO ?? '—'}%</b></p>}
      {pos != null && (
        <div className="pb-range num" title="Where the price sits between the low and the high of the day (closes)">
          <span>{nf(lo!)}</span><i><b style={{ left: `${pos}%` }} /></i><span>{nf(hi!)}</span>
        </div>
      )}
    </div>
  );
}

function ScoreCard({ o, panel }: { o: Ov | null; panel: Panel | null }) {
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

function Breadth({ o }: { o: Ov | null }) {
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

function Futures({ o }: { o: Ov | null }) {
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

function Stocks({ p }: { p: Panel | null }) {
  return (
    <Card title="Stocks worth a look" sub={p ? (p.indexDir > 0 ? 'with bullish index futures' : p.indexDir < 0 ? 'with bearish index futures' : 'index futures neutral') : undefined}>
      {!p ? <Loading what="the stocks" err={null} /> : !p.top.length ? <p className="muted">No heavyweight lines up with the index futures right now.</p> : (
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
      <ScoreCard o={o} panel={p} />
      <div className="nb-cards" aria-label="What can I do">{main.map((n) => <Instrument key={n} name={n} line={b.lines[n]} extra={<Extra name={n} line={b.lines[n]} />} />)}</div>
      <div className="nb-rows" aria-label={b.mcxFirst ? 'Indices at the close' : 'Commodities'}>{rest.map((n) => <Row key={n} name={n} line={b.lines[n]} />)}</div>
      <h3 className="pb-h">The trade</h3>
      <IndexSync />
      <div className="pb-row plan">
        <OutlookGroup names={b.mcxFirst ? [...ALL_MCX, ...INDICES] : [...INDICES, ...ALL_MCX]} />
        <PredictCard />
      </div>
      <h3 className="pb-h">Is the move supported?</h3>
      <div className="pb-row">
        <ScoreDetailCard compact />
        <Breadth o={o} />
        <Futures o={o} />
      </div>
      <h3 className="pb-h">Who is behind it, and what to watch</h3>
      <div className="pb-row">
        <Movers heat={b.heat.data} lines={b.lines} err={b.heat.err} />
        <Stocks p={p} />
        <WatchOut vix={b.vix} />
      </div>
      <p className="small-note">Each index call is the one Chart View shows; the market score is a separate, wider reading. Rules of thumb, not tested and not a forecast. Nothing here places an order.</p>
    </div>
  );
}
