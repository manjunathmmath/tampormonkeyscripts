import { SideStrength } from '../components/SideStrength';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, history, universe, type ConsensusResult } from '../api';
import { Icon } from '../components/Icon';
import { Info } from '../components/Info';
import { asOfQuery, dayFor, getSnapshot, marketState, nf, nfi, tradingDayNow } from '../lib/format';
import { entryChecks, entryVerdict, readiness, type CheckIn } from '../lib/entryCheck';
import { useLiveTicks } from '../lib/live';
import { isStale, ratioAt, sortCards, type CardKey } from '../lib/planBoard';
import { useRefresh } from '../lib/refresh';
import { PlanBox, q, type Outlook } from './DashboardPanels';

const MCX = ['GOLDM', 'SILVERM', 'CRUDEOILM', 'NATGASMINI'];
const ZONES = ['AST', 'ASO', 'BSO', 'BST'] as const;
const ADDED = 'groot.planboard.added';

interface Pick { name: string; zone: string; dir: number; changePct: number }
interface Screen { scanning: boolean; scanned: number; total: number; picks: Pick[]; rest: Pick[] }
type Cons = ConsensusResult & { deadZoneBand: { broken: unknown } | null };
interface Read { at: number; key: string; o: Outlook | null; cons: Cons | null; candle: { open: number; high: number; low: number; close: number } | null; token: number | null; err: string | null }

const label = (n: string): string => (n === 'CRUDEOILM' ? 'CRUDE OIL M' : n === 'NATGASMINI' ? 'NATURAL GAS M' : n);
const px = (n: number): string => (Math.abs(n) < 1000 ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : nfi(Math.round(n)));

/** what was read stays when you leave the page and come back */
const cache = new Map<string, Read>();

async function readName(name: string, key: string, universeNames: Record<string, number>): Promise<Read> {
  const day = dayFor(name);
  const base: Read = { at: Date.now(), key, o: null, cons: null, candle: null, token: universeNames[name] ?? null, err: null };
  try {
    // the plan first: it loads the option chain the other reads then share
    base.o = await api<Outlook>(`/outlook?${q(name)}`);
    base.cons = await api<Cons>(`/consensus?${q(name)}`).catch(() => null);
    if (MCX.includes(name)) base.token = (await api<{ token: number }>(`/commodity?name=${name}&day=${day}${asOfQuery()}`).catch(() => null))?.token ?? null;
    if (base.token) {
      const c = (await history(base.token, `${day} 00:00:00`, `${day} 23:59:00`).catch(() => [])).filter((k) => !getSnapshot() || String(k[0]).slice(11, 16) <= getSnapshot());
      // while the market runs the newest candle is still forming, so the one before it is judged
      const k = c[c.length - (marketState(Date.now(), MCX.includes(name)).open && !getSnapshot() ? 2 : 1)];
      base.candle = k ? { open: Number(k[1]), high: Number(k[2]), low: Number(k[3]), close: Number(k[4]) } : null;
    }
  } catch (e) {
    base.err = (e as Error).message;
  }
  base.at = Date.now();
  return base;
}

/** Reads the names one at a time (so the charts are not starved), oldest first, and again when a read grows old. */
function useReads(names: string[]): { reads: Map<string, Read>; busy: string | null; again: (name: string) => void } {
  const [, setN] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const wanted = useRef(names);
  wanted.current = names;
  const key = `${getSnapshot()}|${tradingDayNow()}`;
  const keyRef = useRef(key);
  keyRef.current = key;
  const forced = useRef(new Set<string>());
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const step = async (): Promise<void> => {
      if (!live) return;
      const next = document.visibilityState === 'visible'
        ? wanted.current.find((n) => forced.current.has(n)) ?? wanted.current.find((n) => isStale(cache.get(n), keyRef.current, Date.now(), marketState(Date.now(), MCX.includes(n)).open))
        : undefined;
      if (next) {
        forced.current.delete(next);
        setBusy(next);
        const u = await universe().catch(() => ({ names: {} }));
        cache.set(next, await readName(next, keyRef.current, u.names));
        if (!live) return;
        setN((x) => x + 1);
        setBusy(null);
      }
      timer = window.setTimeout(() => void step(), next ? 300 : 3000);
    };
    void step();
    return () => {
      live = false;
      if (timer) window.clearTimeout(timer);
    };
  }, []);
  return { reads: cache, busy, again: (n) => { forced.current.add(n); } };
}

interface CardData extends CardKey { name: string; zone: string | null; read?: Read; price: number | null; input: CheckIn | null; checks: ReturnType<typeof entryChecks> | null }

function PlanCard({ c, busy, again }: { c: CardData; busy: boolean; again: () => void }) {
  const r = c.read;
  const o = r?.o;
  const plan = o?.ok ? o.plan : null;
  const rd = c.checks ? readiness(c.checks) : null;
  const atEntry = plan?.t1 ? ratioAt(plan.entryPx, plan.stop, plan.t1.price, plan.long) : null;
  const now = plan?.t1 && c.price != null ? ratioAt(c.price, plan.stop, plan.t1.price, plan.long) : null;
  const verdict = c.input ? entryVerdict(c.input) : null;
  return (
    <article className={`plb-card ${plan ? (plan.long ? 'up' : 'dn') : ''}`}>
      <header>
        <a href={`#/chart/${encodeURIComponent(c.name)}`} title="Open in Chart View"><b>{label(c.name)}</b></a>
        {c.zone && <span className="pill">9:15 {c.zone}</span>}
        <span className="num plb-px">{c.price != null ? nf(c.price) : '—'}</span>
        <a className="plb-again" href={`#/timeline/${encodeURIComponent(c.name)}`} title="Timeline of the day" aria-label={`Timeline of ${label(c.name)}`}><Icon name="clock" size={15} /></a>
        <button type="button" className="plb-again" onClick={again} title="Read this one again" aria-label={`Read ${label(c.name)} again`} disabled={busy}><Icon name="refresh" size={15} /></button>
      </header>
      {!r ? <p className="muted plb-wait">{busy ? 'Reading…' : 'Waiting its turn…'}</p> : r.err ? <p className="muted plb-wait">Could not be read: {r.err}</p> : !plan ? (
        <p className="muted plb-wait">{o && !o.ok ? o.why : 'No clear direction, so no plan.'}</p>
      ) : (
        <>
          <div className="plb-top">
            <b className={plan.long ? 'up' : 'dn'}>{o!.forced ? 'LEAN' : 'PLAN'}: {plan.long ? 'LONG' : 'SHORT'}</b>
            <span className={`ol-badge r${o!.rank}`} title="How well the signal groups agree, not the chance of winning">{['', 'LOW', 'MEDIUM', 'HIGH'][o!.rank]}</span>
          </div>
          <SideStrength cons={r.cons} />
          <PlanBox plan={plan} spot={c.price} />
          <p className="plb-r num" title="Gain to target 1 for each 1 risked to the stop">
            At entry <b>{atEntry != null ? `${atEntry.toFixed(1)}R` : '—'}</b> · now <b className={now != null && now >= 1.5 ? 'up' : 'dn'}>{now != null ? `${now.toFixed(1)}R` : 'no trade'}</b>
          </p>
          {rd && c.checks && (
            <div className="plb-check">
              <span className={`ec-badge ${rd.word === 'READY' ? 'up' : rd.word === 'ALMOST' ? 'warn' : 'flat'}`}>{rd.passed} of {c.checks.length} · {rd.word}</span>
              <span className="ec-dots">{c.checks.map((x) => <i key={x.label} className={x.ok ? 'on' : ''} title={`${x.label}: ${x.text}`} />)}</span>
            </div>
          )}
          {verdict && <p className={`ec-verdict ${verdict.tone}`}><b>{verdict.title}.</b> {verdict.text}</p>}
          <small className="muted plb-at">plan read {new Date(r.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</small>
        </>
      )}
    </article>
  );
}

const readAdded = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(ADDED) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** Every plan on one page: the commodities first, then the best 9:15 breakout stocks. */
export function PlanBoard() {
  const { tick } = useRefresh();
  const day = tradingDayNow();
  const [screen, setScreen] = useState<Screen | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [side, setSide] = useState<'all' | 'long' | 'short'>('all');
  const [zones, setZones] = useState<string[]>([...ZONES]);
  const [near, setNear] = useState(false);
  const [added, setAdded] = useState<string[]>(readAdded);
  const [guard, setGuard] = useState<boolean | null>(null);

  // the stock list is screened once, and again on Refresh or while the 9:15 scan is still running
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const load = (): void => {
      api<Screen>(`/insight/planscreen?day=${day}`).then((s) => {
        if (!live) return;
        setScreen(s);
        setErr(null);
        if (s.scanning) timer = window.setTimeout(load, 8000);
      }).catch((e: Error) => live && setErr(e.message));
    };
    load();
    api<{ marketSignal: string }>(`/finalverdict?name=NIFTY%2050&day=${day}${asOfQuery()}`).then((v) => live && setGuard(v.marketSignal === 'NO TRADE')).catch(() => undefined);
    return () => {
      live = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [day, tick]);

  const picks = screen?.picks ?? [];
  const known = new Map([...picks, ...(screen?.rest ?? [])].map((p) => [p.name, p]));
  const stocks = [...new Set([...picks.map((p) => p.name), ...added.filter((n) => known.has(n))])];
  const names = [...MCX, ...stocks];
  const { reads, busy, again } = useReads(names);
  const tokens = names.map((n) => reads.get(n)?.token).filter((t): t is number => !!t);
  const { ticks } = useLiveTicks(tokens, !getSnapshot());

  const card = (name: string, order: number): CardData => {
    const read = reads.get(name);
    const o = read?.o;
    const plan = o?.ok ? o.plan : null;
    const t = read?.token ? ticks[read.token] : undefined;
    const price = (t && t.ltp > 0 ? t.ltp : null) ?? read?.candle?.close ?? o?.spot ?? null;
    const input: CheckIn | null = plan && price != null
      ? { long: plan.long, entry: plan.entryPx, stop: plan.stop, t1: plan.t1?.price ?? null, price, call: read?.cons?.outcome ?? '', candle: read?.candle ?? null, deadZone: !!read?.cons?.deadZoneBand && !read.cons.deadZoneBand.broken, guard: MCX.includes(name) ? null : guard }
      : null;
    const checks = input ? entryChecks(input) : null;
    return {
      name, order, read, price, input, checks, zone: known.get(name)?.zone ?? null,
      state: !read ? 'waiting' : plan ? 'plan' : 'none',
      passed: checks?.filter((x) => x.ok).length ?? 0,
      away: plan && price ? Math.abs(price - plan.entryPx) / price : Infinity,
      long: plan ? plan.long : null,
      inZone: !!checks?.[0]?.ok,
    };
  };
  const keep = (c: CardData): boolean => {
    if (side !== 'all' && c.long !== null && c.long !== (side === 'long')) return false;
    if (side !== 'all' && c.state === 'none') return false;
    if (near && !c.inZone) return false;
    return c.zone === null || zones.includes(c.zone);
  };
  const mcxCards = MCX.map((n, i) => card(n, i)).filter(keep);
  const stockCards = sortCards(stocks.map((n, i) => card(n, i))).filter(keep);
  const done = names.filter((n) => reads.get(n)).length;
  const others = useMemo(() => (screen?.rest ?? []).filter((p) => !added.includes(p.name)), [screen, added]);
  const setAdd = (list: string[]): void => {
    setAdded(list);
    try {
      localStorage.setItem(ADDED, JSON.stringify(list));
    } catch {
      /* not remembered */
    }
  };
  const grid = (list: CardData[]) => <div className="plb-grid">{list.map((c) => <PlanCard key={c.name} c={c} busy={busy === c.name} again={() => again(c.name)} />)}</div>;

  return (
    <div className="page plb-page">
      <header className="page-head">
        <h1>Plan board <Info text="The commodities, then the 20 strongest 9:15 breakout stocks (10 up, 10 down), each with its plan. Plans are read one at a time, so the first pass takes a few minutes, and are read again after about 12 minutes. Prices move from the live feed. R is the gain to target 1 for each 1 risked to the stop. The entry check is a checklist, not the chance of winning. Rules of thumb, not tested; nothing places an order." /></h1>
        <span className="muted num">{done} of {names.length} read{busy ? ` · now ${label(busy)}` : ''}</span>
      </header>
      <div className="plb-bar">
        <a className="link-btn" href="#/radar">Distance to entry (Radar) →</a>
        <div className="seg" role="group" aria-label="Side">
          {(['all', 'long', 'short'] as const).map((s) => <button key={s} className={side === s ? 'on' : ''} onClick={() => setSide(s)}>{s === 'all' ? 'All' : s === 'long' ? 'Long' : 'Short'}</button>)}
        </div>
        {ZONES.map((z) => <button key={z} className={`chip${zones.includes(z) ? ' on' : ''}`} aria-pressed={zones.includes(z)} onClick={() => setZones(zones.includes(z) ? zones.filter((x) => x !== z) : [...zones, z])}>{z}</button>)}
        <label className="auto-toggle"><input type="checkbox" checked={near} onChange={(e) => setNear(e.target.checked)} /> In the entry zone only</label>
        {others.length > 0 && (
          <select value="" onChange={(e) => e.target.value && setAdd([...added, e.target.value])} aria-label="Add another breakout stock">
            <option value="">+ Add a stock ({others.length})</option>
            {others.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.zone}</option>)}
          </select>
        )}
        {added.length > 0 && <button className="btn" onClick={() => setAdd([])}>Clear added</button>}
      </div>
      {err && <p className="banner err">{err}</p>}
      <h3 className="pb-h">Commodities</h3>
      {mcxCards.length ? grid(mcxCards) : <p className="muted">None match the filters.</p>}
      <h3 className="pb-h">Breakout stocks</h3>
      {!screen ? <p className="muted state-note is-loading">Screening the stocks…</p> : screen.scanning ? <p className="muted">The 9:15 scan is running: {screen.scanned} of {screen.total} stocks.</p> : stockCards.length ? grid(stockCards) : <p className="muted">{picks.length ? 'None match the filters.' : 'No breakout stock passes the quick screen.'}</p>}
      <p className="small-note">Twenty ideas are not twenty trades. Take only what passes your checks and fits your loss limit.</p>
    </div>
  );
}
