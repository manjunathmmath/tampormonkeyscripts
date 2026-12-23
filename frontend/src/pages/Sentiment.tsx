import { useCallback, useEffect, useState } from 'react';
import { api, history, universe, type ConsensusResult } from '../api';
import { InstrumentPicker } from '../components/InstrumentPicker';
import { Info } from '../components/Info';
import { Sparkline } from '../components/Sparkline';
import { asOfQuery, dayFor, getSnapshot, nf, nfi, signed, tone } from '../lib/format';
import { useOnDemand } from '../lib/refresh';
import { nearLevels, type Level } from '../lib/now';
import { notes, overall, read, summary, swing, today, type Day, type Reading } from '../lib/sentiment';
import { FearGreedCard } from './DashboardPanels';
import { WatchOut } from './NowBoard';
import { q, useLive } from './DashboardPanels';

const INDICES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
const MCX = ['GOLDM', 'SILVERM', 'CRUDEOILM', 'NATGASMINI'];
const NOT_STOCKS = new Set([...INDICES, 'NIFTY FIN SERVICE', 'NIFTY MID SELECT', 'BANKEX', 'GIFT NIFTY', 'INDIA VIX']);
const RECENT = 'groot.sentiment.recent';
const label = (n: string): string => (n === 'NIFTY BANK' ? 'BANK NIFTY' : n === 'CRUDEOILM' ? 'CRUDE OIL M' : n === 'NATGASMINI' ? 'NATURAL GAS M' : n);
const px = (n: number): string => (Math.abs(n) < 1000 ? nf(n) : nfi(Math.round(n)));
const words = (r: string): string => r.replace('SHOT_', 'SHORT_').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

interface Data { candles: [number, number, number][]; open: number | null; price: number | null; prevClose: number | null; closes: number[]; line: number[]; past: Day[] }

/** today's candles and the daily closes before the day shown */
function useData(name: string): { data: Data | null; err: string | null } {
  const [d, setD] = useState<(Data & { name: string }) | null>(null);
  const [fail, setFail] = useState<{ name: string; why: string } | null>(null);
  const [again, setAgain] = useState(0);
  const day = dayFor(name);
  useOnDemand(async () => {
    try {
      const token = MCX.includes(name) ? (await api<{ token: number }>(`/commodity?name=${name}&day=${day}${asOfQuery()}`)).token : (await universe()).names[name];
      if (!token) throw new Error('no instrument found for it');
      const back = new Date(Date.parse(`${day}T00:00:00Z`) - 110 * 86400000).toISOString().slice(0, 10);
      const [five, daily] = await Promise.all([history(token, `${day} 00:00:00`, `${day} 23:59:00`), history(token, `${back} 00:00:00`, `${day} 23:59:59`, 'day')]);
      const snap = getSnapshot();
      const c = five.filter((k) => String(k[0]).slice(0, 10) === day && (!snap || String(k[0]).slice(11, 16) <= snap));
      const past = daily.filter((k) => String(k[0]).slice(0, 10) < day).map((k) => ({ high: Number(k[2]), low: Number(k[3]), close: Number(k[4]) }));
      const closes = past.map((x) => x.close);
      const last = c[c.length - 1];
      setD({ name, candles: c.map((k) => [Number(k[2]), Number(k[3]), Number(k[4])]), open: c[0] ? Number(c[0][1]) : null, price: last ? Number(last[4]) : null, prevClose: closes[closes.length - 1] ?? null, closes, past, line: c.map((k) => Number(k[4])) });
      setFail(null);
    } catch (e) {
      // the card keeps what it had, says why, and tries again
      setFail({ name, why: (e as Error).message });
      window.setTimeout(() => setAgain((n) => (n < 5 ? n + 1 : n)), 8000);
    }
  }, [name, day, again]);
  return { data: d && d.name === name ? d : null, err: fail && fail.name === name ? fail.why : null };
}

function Side({ title, r }: { title: string; r: Reading }) {
  return (
    <div className={`sn-side ${r.tone}`}>
      <small>{title}</small>
      <b>{r.mood}</b>
      <span className="sn-meter" role="img" aria-label={`${r.up} up, ${r.down} down of ${r.total}`}>
        {r.factors.map((f) => <i key={f.label} className={f.dir > 0 ? 'up' : f.dir < 0 ? 'dn' : ''} />)}
      </span>
      <em className="num">{r.up} up · {r.down} down · {r.total - r.up - r.down} neither</em>
    </div>
  );
}

function Factors({ r }: { r: Reading }) {
  return (
    <ul className="sn-factors">
      {r.factors.map((f) => <li key={f.label}><i className={f.dir > 0 ? 'up' : f.dir < 0 ? 'dn' : 'muted'}>{f.dir > 0 ? '▲' : f.dir < 0 ? '▼' : '–'}</i><span>{f.label}</span><b className="num">{f.text}</b></li>)}
    </ul>
  );
}

interface Heat { rows: { name: string; ltp: number; prev: number | null }[] }

/** One instrument: how it leans today and over recent weeks, with every fact behind it. */
interface Next { asOf: string; like: string; n: number; up: number; down: number; low: number; high: number; usualUp: number; usualN: number; move: number; lean: 'up' | 'down' | 'none' }

/** how often the next day closed higher after days like this one; renders nothing until there is something to say */
function NextDayLine({ name }: { name: string }) {
  const x = useLive<Partial<Next>>(`/insight/nextday?name=${encodeURIComponent(name)}&day=${dayFor(name)}`, 900000).data;
  if (!x || x.n == null || !x.lean) return null;
  return (
    <p className={`sn-next ${x.lean === 'up' ? 'up' : x.lean === 'down' ? 'dn' : ''}`}
      title={`Days after which ${x.like}. Counted from ${x.usualN} days of daily prices up to ${x.asOf} (today's price so far, if the market is open). The true share is likely between ${x.low}% and ${x.high}%; all days closed up ${x.usualUp}% of the time. Price only: no OI, futures or news. A past frequency, not a forecast.`}>
      <b>Next day: up {x.up}% · down {x.down}%</b>
      <span>{x.n} similar days · {x.lean === 'none' ? 'no clear lean' : `leans ${x.lean} more than usual`} · usual move ±{x.move}%</span>
    </p>
  );
}

function Card({ name, breadth, niftyPct, open, onRead }: { name: string; breadth?: { up: number; down: number } | null; niftyPct?: number | null; open?: boolean; onRead?: (name: string, now: Reading) => void }) {
  const { data, err } = useData(name);
  const cons = useLive<ConsensusResult>(`/consensus?${q(name)}`, 180000).data;
  const view = useLive<{ trend: { dir: number; verdict: string } | null }>(`/insight/daily?name=${encodeURIComponent(name)}&day=${dayFor(name)}`, 3600000).data;
  const [more, setMore] = useState(!!open);
  const lv = useLive<{ zones: Level[] }>(`/levels?${q(name)}`, 300000).data;
  const change = data?.price != null && data.prevClose ? ((data.price - data.prevClose) / data.prevClose) * 100 : null;
  const now = today({
    price: data?.price ?? null, prevClose: data?.prevClose ?? null, open: data?.open ?? null, candles: data?.candles ?? [],
    net: cons ? cons.net : null, call: cons?.outcome ?? '', futuresDir: cons?.score.futures?.dir ?? null, futuresWord: words(cons?.score.futures?.remark ?? ''),
    zone: cons?.score.zone ?? null, breadth, versusNifty: niftyPct != null && change != null ? change - niftyPct : null,
  });
  const days = swing({ price: data?.price ?? null, closes: data?.closes ?? [], view: view?.trend ?? null });
  const loading = !data || !cons;
  const price = data?.price ?? null;
  const walls = price != null && lv ? nearLevels(lv.zones ?? [], price) : { res: null, sup: null };
  const seen = notes({
    now, days, price, call: cons?.outcome ?? '', past: data?.past ?? [],
    todayHigh: data?.candles.length ? Math.max(...data.candles.map((c) => c[0])) : null,
    todayLow: data?.candles.length ? Math.min(...data.candles.map((c) => c[1])) : null,
    dayAverage: data?.candles.length ? data.candles.reduce((a, [h, l, c]) => a + (h + l + c) / 3, 0) / data.candles.length : null,
    support: walls.sup, resistance: walls.res,
  });
  // the page's headline is made from the cards' own readings
  const mood = loading ? '' : `${now.mood}|${now.up}|${now.down}`;
  const none = read([]);
  useEffect(() => {
    if (mood) onRead?.(name, now);
  }, [mood]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <article className="card sn-card">
      <header>
        <a href={`#/chart/${encodeURIComponent(name)}`} title="Open in Chart View"><b>{label(name)}</b></a>
        <span className="num">{data?.price != null ? px(data.price) : data?.prevClose != null ? px(data.prevClose) : '—'} {change != null && <i className={tone(change)}>{signed(change)}%</i>}</span>
      </header>
      <div className="sn-sides">
        <Side title={`Today (${dayFor(name)})`} r={data ? now : none} />
        <Side title="Days to weeks" r={data ? days : none} />
      </div>
      <p className="sn-sum">{!data && err ? `Price data could not be read: ${err}` : loading ? 'Reading…' : summary(now, days)}</p>
      {!MCX.includes(name) && <NextDayLine name={name} />}
      <ul className="sn-notes">{!loading && seen.map((x) => <li key={x.text} className={x.kind}>{x.text}</li>)}</ul>
      {data && data.line.length > 1 && <Sparkline values={data.line} base={data.prevClose ?? undefined} tone={change == null || change >= 0 ? 'up' : 'dn'} height={34} />}
      <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '▾ Hide' : '▸ Show'} the reasons</button>
      {more && (
        <div className="sn-why">
          <div><h4>Today</h4><Factors r={now} /></div>
          <div><h4>Days to weeks</h4><Factors r={days} /></div>
        </div>
      )}
    </article>
  );
}

const readRecent = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
};

/** How the market and any stock are leaning: indices and commodities on one tab, a stock of your choice on the other. */
export function Sentiment({ name, go }: { name: string | null; go: (p: string) => void }) {
  const [tab, setTab] = useState<'market' | 'stock'>(name ? 'stock' : 'market');
  const [stocks, setStocks] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const stock = name ?? recent[0] ?? 'RELIANCE';
  const heat = useLive<Heat>('/heatmap', 60000).data;
  const rows = (heat?.rows ?? []).filter((r) => !NOT_STOCKS.has(r.name) && !MCX.includes(r.name) && r.prev);
  const breadth = rows.length ? { up: rows.filter((r) => r.ltp > r.prev!).length, down: rows.filter((r) => r.ltp < r.prev!).length } : null;
  const nifty = heat?.rows.find((r) => r.name === 'NIFTY 50');
  const [reads, setReads] = useState<Record<string, Reading>>({});
  const onRead = useCallback((n: string, r: Reading) => setReads((x) => ({ ...x, [n]: r })), []);
  const group = (names: string[]) => overall(names.flatMap((n) => (reads[n] ? [{ name: label(n), now: reads[n]! }] : [])));
  const idx = group(INDICES);
  const com = group(MCX);
  const vix = heat?.rows.find((r) => r.name === 'INDIA VIX') ?? null;
  const niftyPct = nifty?.prev ? ((nifty.ltp - nifty.prev) / nifty.prev) * 100 : null;

  useEffect(() => {
    universe().then((u) => setStocks(Object.keys(u.names).filter((n) => !NOT_STOCKS.has(n)).sort())).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!name) return;
    setTab('stock');
    const next = [name, ...readRecent().filter((n) => n !== name)].slice(0, 8);
    setRecent(next);
    try {
      localStorage.setItem(RECENT, JSON.stringify(next));
    } catch {
      /* not remembered */
    }
  }, [name]);

  return (
    <div className="page sn-page">
      <header className="page-head">
        <h1>Sentiment <Info text="How an instrument is leaning, from facts that each point up, down or neither, counted equally. Today uses the price against yesterday, the open and the day's average, the signal call, futures, the first candle zone, and breadth (indices) or strength against NIFTY (stocks). Days to weeks uses the last 5 and 20 sessions, the 20 and 50 day averages and the daily chart view. It describes where things stand; it is not a forecast or a call to buy or sell." /></h1>
        <div className="seg" role="tablist" aria-label="Sentiment">
          <button role="tab" aria-selected={tab === 'market'} className={tab === 'market' ? 'on' : ''} onClick={() => setTab('market')}>Indices &amp; commodities</button>
          <button role="tab" aria-selected={tab === 'stock'} className={tab === 'stock' ? 'on' : ''} onClick={() => setTab('stock')}>Stocks</button>
        </div>
      </header>

      <details className="sn-tested">
        <summary><b>Tested on past data: the days-to-weeks reading did not predict the next 5 days.</b> Use it to see where things stand, not to decide a trade.</summary>
        <p>May 2024 to November 2026, price facts only. Share of times price was higher 5 sessions later:</p>
        <div className="rp-scroll">
          <table className="rp-table num">
            <thead><tr><th>After</th><th>NIFTY 50</th><th>BANK NIFTY</th><th>215 F&amp;O stocks</th></tr></thead>
            <tbody>
              <tr><td>Strongly bullish</td><td>55%</td><td>54%</td><td>50%</td></tr>
              <tr><td>Strongly bearish</td><td>41%</td><td>54%</td><td>52%</td></tr>
              <tr><td>Any day</td><td>51%</td><td>54%</td><td>50%</td></tr>
            </tbody>
          </table>
        </div>
        <p>Not tested: the Today reading, the daily chart view fact, SENSEX and the commodities (too little history). Periods overlap and stocks move together, and costs are not counted. This is a one-time result, not updated by the app.</p>
      </details>

      {tab === 'market' ? (
        <>
          <section className="sn-head" aria-label="In one line">
            <p className={idx.tone}><b>Indices:</b> {idx.text}</p>
            <p className={com.tone}><b>Commodities:</b> {com.text}</p>
          </section>
          <h3 className="pb-h">Indices</h3>
          <div className="sn-grid three">{INDICES.map((n) => <Card key={n} name={n} breadth={breadth} onRead={onRead} />)}</div>
          <h3 className="pb-h">Commodities</h3>
          <div className="sn-grid four">{MCX.map((n) => <Card key={n} name={n} onRead={onRead} />)}</div>
          <h3 className="pb-h">The wider mood, and what to watch</h3>
          <div className="pb-row two dd sn-wide">
            <WatchOut vix={vix} />
            <FearGreedCard />
          </div>
        </>
      ) : (
        <>
          <div className="sn-pick">
            <InstrumentPicker value={stock} options={stocks.length ? stocks : [stock]} quick={recent.length ? recent : ['RELIANCE', 'HDFCBANK', 'ICICIBANK', 'SBIN']} onChange={(n) => go(`sentiment/${encodeURIComponent(n)}`)} />
            {recent.filter((n) => n !== stock).map((n) => <button key={n} className="chip" onClick={() => go(`sentiment/${encodeURIComponent(n)}`)}>{n}</button>)}
            <a className="link-btn" href={`#/timeline/${encodeURIComponent(stock)}`}>Timeline of the day →</a>
          </div>
          <div className="sn-one"><Card key={stock} name={stock} niftyPct={niftyPct} open /></div>
        </>
      )}
      <p className="small-note">Sentiment says how things lean now, not what happens next. Many strong readings turn the next day. Nothing here places an order.</p>
    </div>
  );
}
