import { leanWord } from '../lib/leanWord';
import { SideStrength } from '../components/SideStrength';
import { useState } from 'react';
import { api, history, universe, type ConsensusResult } from '../api';
import { Sparkline } from '../components/Sparkline';
import { asOfQuery, dayFor, getSnapshot, marketState, nf, nfi, signed, tone, tradingDayNow } from '../lib/format';
import { useOnDemand } from '../lib/refresh';
import { marketHeadline, movers, nearLevels, whatChanges, whyLines, type Level } from '../lib/now';
import { Card, Loading, q, useLive, type Outlook } from './DashboardPanels';

export const INDICES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
export const COMMODITIES = ['GOLDM', 'SILVERM', 'CRUDEOILM'];
export const ALL_MCX = [...COMMODITIES, 'NATGASMINI'];
/** names in the live price list that are not stocks */
const NOT_STOCKS = new Set(['NIFTY 50', 'NIFTY BANK', 'SENSEX', 'NIFTY FIN SERVICE', 'NIFTY MID SELECT', 'BANKEX', 'GIFT NIFTY', 'INDIA VIX']);
export const label = (n: string): string => (n === 'NIFTY BANK' ? 'BANK NIFTY' : n === 'CRUDEOILM' ? 'CRUDE OIL M' : n === 'NATGASMINI' ? 'NATURAL GAS M' : n);

export interface Line { candle?: { open: number; high: number; low: number; close: number } | null; closes: number[]; prev: number | null; prevHigh: number | null; prevLow: number | null; ltp: number | null }
interface Heat { rows: { name: string; ltp: number; prev: number | null }[]; weights: Record<'NIFTY 50' | 'NIFTY BANK', Record<string, number>> }
type Cons = ConsensusResult & { families: { name: string; dir: number }[]; deadZoneBand: { lo: number; hi: number; broken: unknown } | null };

export const change = (l: Line | undefined): number | null => (l?.ltp != null && l.prev ? ((l.ltp - l.prev) / l.prev) * 100 : null);

/** today's 5-minute closes and the official previous close of each name */
export function useLines(names: string[]): Record<string, Line> {
  const [lines, setLines] = useState<Record<string, Line>>({});
  const stamp = names.map((n) => `${n}@${dayFor(n)}`).join('|') + getSnapshot();
  useOnDemand(async () => {
    const u = await universe().catch(() => null);
    await Promise.all(names.map(async (name) => {
      try {
        const d = dayFor(name);
        const token = ALL_MCX.includes(name) ? (await api<{ token: number }>(`/commodity?name=${name}&day=${d}${asOfQuery()}`)).token : u?.names[name];
        if (!token) return;
        const back = new Date(Date.parse(`${d}T00:00:00Z`) - 12 * 86400000).toISOString().slice(0, 10);
        const [c, daily] = await Promise.all([history(token, `${d} 00:00:00`, `${d} 23:59:00`), history(token, `${back} 00:00:00`, `${d} 23:59:59`, 'day')]);
        const snap = getSnapshot();
        const closes = c.filter((k) => String(k[0]).slice(0, 10) === d && (!snap || String(k[0]).slice(11, 16) <= snap)).map((k) => Number(k[4]));
        const before = daily.filter((k) => String(k[0]).slice(0, 10) < d);
        const y = before[before.length - 1];
        const today = c.filter((k) => String(k[0]).slice(0, 10) === d && (!snap || String(k[0]).slice(11, 16) <= snap));
        // while the market trades the newest candle is still forming, so the one before it is the last finished
        const k = today[today.length - (!snap && marketState(Date.now(), ALL_MCX.includes(name)).open ? 2 : 1)];
        // after the close the price is the exchange's closing price (the day candle), as the top bar and Kite show it, not the last 5-minute trade
        const ist = new Date(Date.now() + 19800000);
        const over = !marketState(Date.now(), ALL_MCX.includes(name)).open || d < ist.toISOString().slice(0, 10) || (!ALL_MCX.includes(name) && ist.getUTCHours() * 60 + ist.getUTCMinutes() > 930);
        const official = !snap && over ? daily.find((k) => String(k[0]).slice(0, 10) === d) : undefined;
        const line = { candle: k ? { open: Number(k[1]), high: Number(k[2]), low: Number(k[3]), close: Number(k[4]) } : null, closes, prev: y ? Number(y[4]) : null, prevHigh: y ? Number(y[2]) : null, prevLow: y ? Number(y[3]) : null, ltp: official ? Number(official[4]) : closes[closes.length - 1] ?? null };
        setLines((x) => ({ ...x, [name]: line }));
      } catch {
        /* that card keeps what it had; the others are unaffected */
      }
    }));
  }, [stamp]);
  return lines;
}

/** everything one name's card or table row shows */
export function useRead(name: string, line?: Line) {
  const { data: c, err } = useLive<Cons>(`/consensus?${q(name)}`);
  const o = useLive<Outlook>(`/outlook?${q(name)}`).data;
  const lv = useLive<{ zones: Level[]; spot: number | null }>(`/levels?${q(name)}`).data;
  const price = line?.ltp ?? lv?.spot ?? o?.spot ?? null;
  const chg = change(line);
  const near = price != null && lv ? nearLevels(lv.zones ?? [], price) : { res: null, sup: null };
  const call = c?.outcome ?? '';
  const t = /LONG/.test(call) ? 'up' : /SHORT/.test(call) ? 'dn' : 'flat';
  // a plan is shown only when it points the same way as the call, so one card never says two things
  const plan = o?.ok && o.plan && ((o.plan.long && t === 'up') || (!o.plan.long && t === 'dn')) ? o.plan : null;
  const why = c ? whyLines(c.families ?? []) : null;
  const f = (n: number): string => (Math.abs(n) < 1000 ? n.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : nfi(Math.round(n)));
  return { c, err, price, chg, near, call, t, plan, why, f };
}

/** One instrument: price, the same call Chart View shows, why, the levels either side and what would change it. */
export function Instrument({ name, line, extra }: { name: string; line?: Line; extra?: React.ReactNode }) {
  const { c, err, price, chg, near, call, t, plan, why, f } = useRead(name, line);
  return (
    <article className={`nb-card ${t}`}>
      <header>
        <a href={`#/chart/${encodeURIComponent(name)}`} title="Open in Chart View">{label(name)}</a>
        <span className="num">{price != null ? nf(price) : '—'} {chg != null && <i className={tone(chg)}>{signed(chg)}%</i>}</span>
      </header>
      {!c ? <Loading what="the call" err={err} /> : (
        <>
          <div className="nb-call"><span className={`call big ${t}`}>{leanWord(call)}</span><small>{c.agree} of {c.voting} signal groups agree</small></div>
          <SideStrength cons={c} />
          {why && (why.up || why.dn) && (
            <p className="nb-why">{why.up && <><b className="up">Up:</b> {why.up}. </>}{why.dn && <><b className="dn">Down:</b> {why.dn}.</>}</p>
          )}
          {plan ? (
            <dl className="nb-nums num">
              <div><dt>{plan.long ? 'Buy near' : 'Sell near'}</dt><dd>{f(plan.entryPx)}</dd></div>
              <div><dt>Stop</dt><dd className="dn">{f(plan.stop)}</dd></div>
              <div><dt>Target</dt><dd className="up">{plan.t1 ? f(plan.t1.price) : '—'}</dd></div>
            </dl>
          ) : (
            <dl className="nb-nums num">
              <div><dt>Resistance</dt><dd className="dn">{near.res != null ? f(near.res) : '—'}</dd></div>
              <div><dt>Support</dt><dd className="up">{near.sup != null ? f(near.sup) : '—'}</dd></div>
              <div><dt>Trade</dt><dd>{t === 'flat' ? 'wait' : 'no plan yet'}</dd></div>
            </dl>
          )}
          <p className="nb-change"><b>Changes if:</b> {whatChanges({ call, band: c.deadZoneBand, res: near.res, sup: near.sup, stop: plan?.stop ?? null }, f)}</p>
          {extra}
        </>
      )}
      {line && line.closes.length > 1 && <Sparkline values={line.closes} base={line.prev ?? undefined} tone={chg == null || chg >= 0 ? 'up' : 'dn'} height={38} />}
    </article>
  );
}

/** A commodity or index in one line, for the group that is not trading now. */
export function Row({ name, line }: { name: string; line?: Line }) {
  const { data: c } = useLive<Cons>(`/consensus?${q(name)}`, 300000);
  const chg = change(line);
  const call = c?.outcome ?? '…';
  return (
    <a className="nb-row" href={`#/chart/${encodeURIComponent(name)}`}>
      <b>{label(name)}</b>
      <span className="num">{line?.ltp != null ? nf(line.ltp) : '—'} {chg != null && <i className={tone(chg)}>{signed(chg)}%</i>}</span>
      <span className={`call ${/LONG/.test(call) ? 'up' : /SHORT/.test(call) ? 'dn' : 'flat'}`}>{leanWord(call)}</span>
    </a>
  );
}

export function Movers({ heat, lines, err }: { heat: Heat | null; lines: Record<string, Line>; err: string | null }) {
  const snap = getSnapshot();
  return (
    <Card title="Who is moving it" sub="index points added or taken today">
      {!heat ? <Loading what="the stocks" err={err} /> : (
        <div className="nb-movers">
          {(['NIFTY 50', 'NIFTY BANK'] as const).map((ix) => {
            const prev = lines[ix]?.prev;
            const m = prev ? movers(heat.weights[ix] ?? {}, heat.rows, prev) : null;
            return (
              <div key={ix}>
                <h4>{label(ix)}</h4>
                {!m || (!m.up.length && !m.dn.length) ? <p className="muted small-note">No live stock prices yet.</p> : (
                  <div className="nb-two">
                    {([['Pushing up', m.up, 'up'], ['Pulling down', m.dn, 'dn']] as const).map(([title, list, cls]) => (
                      <ul key={title} aria-label={`${title}, ${label(ix)}`}>
                        <li className="nb-sub">{title}</li>
                        {list.map((x) => <li key={x.name}><a href={`#/chart/${encodeURIComponent(x.name)}`}>{x.name}</a><b className={`num ${cls}`} title={`${signed(x.pct)}% today`}>{signed(x.points, 0)}</b></li>)}
                        {!list.length && <li className="muted">none</li>}
                      </ul>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {snap && <p className="small-note warn-note">These use live prices; they do not follow the snapshot time ({snap}).</p>}
        </div>
      )}
    </Card>
  );
}

interface Sq { signal: { active: boolean; type?: string } }
interface Ev { id: string; ts: number; title: string; untilMin: number; india: { level: string } }
interface Expiries { nseDay: string; indices: { name: string; usedOptions: string | null }[] }

const dm = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

function Squeeze({ name }: { name: string }) {
  const s = useLive<Sq>(`/squeeze?${q(name)}`, 120000).data;
  if (!s?.signal.active) return null;
  const cover = s.signal.type === 'SHORT_COVERING';
  return <li className={cover ? 'up' : 'dn'}><b>{cover ? 'Short covering' : 'Long unwinding'}</b> in {label(name)}: {cover ? 'do not stay short' : 'do not stay long'} without a stop.</li>;
}

export function WatchOut({ vix }: { vix: { ltp: number; prev: number | null } | null }) {
  const ex = useLive<Expiries>('/data/expiries', 3600000).data;
  const ev = useLive<{ items: Ev[] }>('/news/events', 300000).data;
  const macro = useLive<{ verdict: { label: string } }>(`/macro?day=${tradingDayNow()}`, 600000).data;
  const soon = (ev?.items ?? []).filter((e) => e.india.level === 'HIGH' && e.untilMin > -30 && e.untilMin < 2880).slice(0, 3);
  const when = (e: Ev): string => new Date(e.ts + 19800000).toISOString().slice(11, 16);
  const expiries = (ex?.indices ?? []).filter((r) => ['NIFTY', 'BANKNIFTY', 'SENSEX'].includes(r.name) && r.usedOptions);
  const vixChg = vix?.prev ? ((vix.ltp - vix.prev) / vix.prev) * 100 : null;
  return (
    <Card title="Watch out for">
      <ul className="nb-watch">
        {[...INDICES, ...COMMODITIES].map((n) => <Squeeze key={n} name={n} />)}
        {expiries.some((r) => r.usedOptions === ex!.nseDay) && <li className="warn"><b>Expiry today:</b> {expiries.filter((r) => r.usedOptions === ex!.nseDay).map((r) => r.name).join(', ')}. Option prices move fast.</li>}
        {expiries.length > 0 && <li><b>Next expiry:</b> {expiries.map((r) => `${r.name} ${r.usedOptions === ex!.nseDay ? 'today' : dm(r.usedOptions!)}`).join(' · ')}</li>}
        {vix && <li><b>India VIX {nf(vix.ltp)}</b>{vixChg != null && <> ({signed(vixChg)}%)</>}: {vix.ltp > 25 ? 'very high, cut size' : vix.ltp > 18 ? 'high, wider stops' : vix.ltp < 13 ? 'low, small moves' : 'normal'}.</li>}
        {soon.map((e) => <li key={e.id}><b>{e.untilMin < 0 ? 'Just now' : e.untilMin < 1440 ? `In ${e.untilMin < 60 ? `${e.untilMin} min` : `${Math.round(e.untilMin / 60)} h`}` : 'Tomorrow'}, {when(e)}:</b> <a href="#/news">{e.title}</a></li>)}
        {ev && !soon.length && <li className="muted">No high-impact event in the next two days.</li>}
        {macro && <li><b>Global backdrop:</b> {macro.verdict.label.toLowerCase()}.</li>}
      </ul>
    </Card>
  );
}

/** the shared data of every dashboard view: price lines, the live stock list and the market in one line */
export function useBoard(names: string[]) {
  const lines = useLines(names);
  const heat = useLive<Heat>('/heatmap', 60000);
  const rows = heat.data?.rows ?? [];
  const stocks = rows.filter((r) => !NOT_STOCKS.has(r.name) && r.prev && !ALL_MCX.includes(r.name));
  const up = stocks.filter((r) => r.ltp > r.prev!).length;
  const down = stocks.filter((r) => r.ltp < r.prev!).length;
  const changes = INDICES.map((n) => change(lines[n])).filter((v): v is number => v != null);
  const nseOpen = marketState(Date.now(), false).open;
  // after the NSE close the commodities are what is trading, so they take the big cards
  const mcxFirst = !nseOpen && marketState(Date.now(), true).open;
  return { lines, heat, vix: rows.find((r) => r.name === 'INDIA VIX') ?? null, up, down, head: marketHeadline(changes, up, down), nseOpen, mcxFirst };
}
export type Board = ReturnType<typeof useBoard>;

export function MarketLine({ b }: { b: Board }) {
  const { head, lines, up, down, nseOpen, mcxFirst } = b;
  return (
    <section className={`nb-head ${head.tone}`} aria-label="What is happening">
      <b>{mcxFirst ? 'NSE closed · ' : !nseOpen ? 'Markets closed · last session: ' : 'Price today: '}{head.title}</b>
      <span className="num">{INDICES.map((n) => { const c = change(lines[n]); return c == null ? null : <span key={n}>{label(n)} <i className={tone(c)}>{signed(c)}%</i></span>; })}</span>
      <span className="num">{head.note}</span>
      {up + down > 0 && <i className="nb-breadth" role="img" aria-label={`${up} stocks up, ${down} down`}><i style={{ width: `${(up / (up + down)) * 100}%` }} /></i>}
    </section>
  );
}
