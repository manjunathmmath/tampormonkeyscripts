import { useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { nf, nfi, signed, tone, tradingDayNow } from '../lib/format';
import { moveBlock, readLayout, saveLayout, type Layout } from '../lib/boardLayout';
import { CommodityGlobalCard } from './CommodityCards';
import { Card, Loading, useLive } from './DashboardPanels';
import { ALL_MCX, COMMODITIES, INDICES, Instrument, MarketLine, Movers, WatchOut, change, label, useBoard, useRead, type Board, type Line } from './NowBoard';

const NOTE = <p className="small-note">Each call is the one Chart View shows. Rules of thumb on live data, not tested and not a forecast. Nothing here places an order.</p>;

function TableRow({ name, line }: { name: string; line?: Line }) {
  const { c, price, chg, near, call, t, plan, f } = useRead(name, line);
  const cell = (v: number | null | undefined, cls = ''): ReactNode => <td className={cls}>{v != null ? f(v) : '—'}</td>;
  return (
    <tr>
      <th scope="row"><a href={`#/chart/${encodeURIComponent(name)}`}>{label(name)}</a></th>
      <td>{price != null ? nf(price) : '—'}</td>
      <td className={tone(chg)}>{chg != null ? `${signed(chg)}%` : '—'}</td>
      <td><span className={`call ${t}`}>{call || '…'}</span></td>
      <td>{c ? `${c.agree} of ${c.voting}` : '—'}</td>
      {cell(plan?.entryPx)}
      {cell(plan?.stop, 'dn')}
      {cell(plan?.t1?.price, 'up')}
      {cell(near.res, 'dn')}
      {cell(near.sup, 'up')}
    </tr>
  );
}

export function Table({ b }: { b: Board }) {
  const names = b.mcxFirst ? [...ALL_MCX, ...INDICES] : [...INDICES, ...ALL_MCX];
  return (
    <div className="card nb-tablewrap">
      <table className="nb-table num">
        <thead><tr><th>Name</th><th>Price</th><th>Today</th><th>Call</th><th>Agree</th><th>Entry</th><th>Stop</th><th>Target</th><th>Resistance</th><th>Support</th></tr></thead>
        <tbody>{names.map((n) => <TableRow key={n} name={n} line={b.lines[n]} />)}</tbody>
      </table>
    </div>
  );
}

/** One table: every instrument on a row. Entry, stop and target show only when a plan agrees with the call. */
export function CompactView() {
  const b = useBoard([...INDICES, ...ALL_MCX]);
  return (
    <div className="nowboard">
      <MarketLine b={b} />
      <Table b={b} />
      {NOTE}
    </div>
  );
}

interface Macro { verdict: { label: string; advice: string }; rows: { key: string; label: string; last: number; dec: number; unit: string; c5: number; reading: string }[] }
interface Heads { items: { id: string; title: string; link: string; ts: number; tag: { level: string } }[] }

export function Cues({ b }: { b: Board }) {
  const { data: m, err } = useLive<Macro>(`/macro?day=${tradingDayNow()}`, 600000);
  const gift = b.lines['GIFT NIFTY'];
  const g = change(gift);
  return (
    <Card title="Global cues" sub={m?.verdict.label}>
      <p className="nb-gift num"><b>GIFT NIFTY {gift?.ltp != null ? nf(gift.ltp) : '—'}</b> {g != null && <span className={tone(g)}>{signed(g)}%</span>} {g != null && <span className="muted">{Math.abs(g) < 0.2 ? 'points to a flat start' : g > 0 ? 'points to a higher start' : 'points to a lower start'}</span>}</p>
      {!m ? <Loading what="the global drivers" err={err} /> : (
        <>
          <div className="rp-scroll">
            <table className="rp-table num">
              <thead><tr><th>Driver</th><th>Last</th><th>5 days</th><th>For India</th></tr></thead>
              <tbody>{m.rows.map((r) => <tr key={r.key}><td>{r.label}</td><td>{r.unit === '%' ? `${r.last.toFixed(r.dec)}%` : `${r.unit}${r.last.toFixed(r.dec)}`}</td><td className={tone(r.c5)}>{signed(r.c5)}{r.unit === '%' ? '' : '%'}</td><td className="nb-reading">{r.reading}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="small-note">{m.verdict.advice}</p>
        </>
      )}
    </Card>
  );
}

export function Yesterday({ b }: { b: Board }) {
  const v = (n: number | null | undefined): string => (n != null ? nfi(Math.round(n)) : '—');
  return (
    <Card title="Levels from the last session" sub="where today may react">
      <div className="rp-scroll">
        <table className="rp-table num">
          <thead><tr><th>Name</th><th>High</th><th>Close</th><th>Low</th></tr></thead>
          <tbody>
            {[...INDICES, ...ALL_MCX].map((n) => {
              const l = b.lines[n];
              return <tr key={n}><td><a href={`#/chart/${encodeURIComponent(n)}`}>{label(n)}</a></td><td className="dn">{v(l?.prevHigh)}</td><td>{v(l?.prev)}</td><td className="up">{v(l?.prevLow)}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function BigNews() {
  const { data, err } = useLive<Heads>('/news/headlines', 600000);
  const list = (data?.items ?? []).filter((h) => h.tag.level === 'HIGH' && Date.now() - h.ts < 18 * 3600000).slice(0, 6);
  return (
    <Card title="Big headlines" sub="last 18 hours">
      {!data ? <Loading what="the headlines" err={err} /> : !list.length ? <p className="muted state-note">No high-impact headline.</p> : (
        <ul className="nb-watch">{list.map((h) => <li key={h.id}><a href={h.link} target="_blank" rel="noreferrer">{h.title}</a> <span className="muted">{Math.max(1, Math.round((Date.now() - h.ts) / 3600000))} h ago</span></li>)}</ul>
      )}
    </Card>
  );
}

/** Before the open: global cues, the last session's levels, what is scheduled and the big headlines. */
export function MorningView() {
  const b = useBoard(['GIFT NIFTY', ...INDICES, ...ALL_MCX]);
  return (
    <div className="nowboard">
      <h3 className="pb-h">What happened overnight</h3>
      <div className="pb-row two">
        <Cues b={b} />
        <BigNews />
      </div>
      <h3 className="pb-h">Today: levels and what to watch</h3>
      <div className="pb-row two">
        <Yesterday b={b} />
        <WatchOut vix={b.vix} />
      </div>
      <p className="small-note">What to know before the open. It describes, it does not predict.</p>
    </div>
  );
}

/** The commodities alone, with the world crude comparison. */
export function CommodityView() {
  const b = useBoard(ALL_MCX);
  return (
    <div className="nowboard">
      <h3 className="pb-h">The trade</h3>
      <div className="nb-cards four">{ALL_MCX.map((n) => <Instrument key={n} name={n} line={b.lines[n]} />)}</div>
      <h3 className="pb-h">World prices, and what to watch</h3>
      <div className="pb-row two">
        <CommodityGlobalCard name="CRUDEOILM" />
        <WatchOut vix={null} />
      </div>
      {NOTE}
    </div>
  );
}

const BLOCKS: Record<string, { title: string; render: (b: Board) => ReactNode }> = {
  market: { title: 'Market in one line', render: (b) => <MarketLine b={b} /> },
  indices: { title: 'Index cards', render: (b) => <div className="nb-cards">{INDICES.map((n) => <Instrument key={n} name={n} line={b.lines[n]} />)}</div> },
  commodities: { title: 'Commodity cards', render: (b) => <div className="nb-cards">{COMMODITIES.map((n) => <Instrument key={n} name={n} line={b.lines[n]} />)}</div> },
  table: { title: 'Compact table', render: (b) => <Table b={b} /> },
  movers: { title: 'Who is moving it', render: (b) => <Movers heat={b.heat.data} lines={b.lines} err={b.heat.err} /> },
  watch: { title: 'Watch out for', render: (b) => <WatchOut vix={b.vix} /> },
  cues: { title: 'Global cues', render: (b) => <Cues b={b} /> },
  levels: { title: 'Last session levels', render: (b) => <Yesterday b={b} /> },
  news: { title: 'Big headlines', render: () => <BigNews /> },
};
const IDS = Object.keys(BLOCKS);
const FIRST = ['market', 'indices', 'movers', 'watch'];
/** blocks that read well at half width; the rest take the whole row */
const HALF = ['movers', 'watch', 'cues', 'levels', 'news'];

/** Your own dashboard: choose the blocks and their order. Kept on this device. */
export function MyBoard() {
  const b = useBoard(['GIFT NIFTY', ...INDICES, ...ALL_MCX]);
  const [layout, setLayout] = useState<Layout>(() => readLayout(IDS, FIRST));
  const [edit, setEdit] = useState(false);
  const change_ = (l: Layout): void => {
    setLayout(l);
    saveLayout(l);
  };
  const shown = layout.order.filter((id) => layout.on.includes(id));
  return (
    <div className="nowboard">
      <div className="nb-edit">
        <button className="btn" aria-expanded={edit} onClick={() => setEdit(!edit)}><Icon name="sliders" size={16} /> {edit ? 'Done' : 'Choose blocks'}</button>
      </div>
      {edit && (
        <ul className="card nb-picker" aria-label="Blocks on my board">
          {layout.order.map((id, i) => (
            <li key={id}>
              <label><input type="checkbox" checked={layout.on.includes(id)} onChange={(e) => change_({ ...layout, on: e.target.checked ? [...layout.on, id] : layout.on.filter((x) => x !== id) })} /> {BLOCKS[id]!.title}</label>
              <button className="btn" disabled={i === 0} onClick={() => change_(moveBlock(layout, id, -1))} aria-label={`Move ${BLOCKS[id]!.title} up`}>▲</button>
              <button className="btn" disabled={i === layout.order.length - 1} onClick={() => change_(moveBlock(layout, id, 1))} aria-label={`Move ${BLOCKS[id]!.title} down`}>▼</button>
            </li>
          ))}
        </ul>
      )}
      <div className="nb-mine">{shown.map((id) => <div key={id} className={HALF.includes(id) ? 'half' : 'full'}>{BLOCKS[id]!.render(b)}</div>)}</div>
      {!shown.length && <p className="muted state-note">No blocks chosen. Press Choose blocks.</p>}
      {NOTE}
    </div>
  );
}
