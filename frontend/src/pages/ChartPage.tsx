import { HeadReads } from '../components/HeadReads';
import { PosChip } from '../components/PosChip';
import { leanWord } from '../lib/leanWord';
import { createPortal } from 'react-dom';
import { planOver, ZONE_SHARE, poorPlan } from '../lib/entryCheck';
import { verdictLine } from '../lib/verdictLine';
import { profileOf, vwapOf } from '../lib/profile';
import { stance } from '../lib/stance';
import { useLive } from './DashboardPanels';
import { oddsWhy, planOdds, type OddsReply } from '../lib/planOdds';
import { PlanStatus, usePlanStatus } from '../components/PlanStatus';
import { explain } from '../lib/explain';
import { thinLabels } from '../lib/chartLabels';
import { SideStrength } from '../components/SideStrength';
import { InstrumentPicker } from '../components/InstrumentPicker';
import { Stamp } from '../components/Stamp';
import { Info } from '../components/Info';
import { IconButton } from '../components/IconButton';
import { FutBar, type FutData } from '../components/FutBar';
import { EntryCheck } from '../components/EntryCheck';
import { shortAnswer, useAnswer } from '../lib/entryStore';
import { futWords, readingAt, runs, scoreWord } from '../lib/strips';
import { FutFlow, FutRead } from '../components/FutFlow';
import { OiMoviePanel, InsightModal, MarkerNote, type InsightTab, type Marker } from '../components/Insights';
import { OiObvBars } from '../components/OiObvBars';
import { useOnDemand } from '../lib/refresh';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ColorType, CrosshairMode, LineStyle, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { api, history, universe, type Candle, type OiAnalysis, type ScanItem, type ScanState, type ScoreResult } from '../api';
import { addDays, asOfQuery, dayFor, getSnapshot, isMcxName, marketState, nf, nfi, signed, tone, tradingDayNow } from '../lib/format';
import { usePoll } from '../lib/hooks';
import { useLiveTicks } from '../lib/live';

const DEFAULT_NAMES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX', 'INDIA VIX'];
const IST_SEC = 19800;

/** lightweight-charts draws UTC, so the IST wall clock is added to show market time on the axis. */
const toTime = (iso: string): UTCTimestamp => (Math.floor(Date.parse(iso.replace('+0530', '+05:30')) / 1000) + IST_SEC) as UTCTimestamp;

const css = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

interface DailyView { name: string; asOf: string | null; trend: { verdict: string; dir: number; conviction: number | null; timing: string | null; entry?: number | null; stop?: number | null; target?: number | null } | null }

const CKEY = 'groot.candles.';
const savedCandles = (name: string, day: string): Candle[] => {
  try {
    const x = JSON.parse(localStorage.getItem(CKEY + name) ?? 'null') as { day: string; c: Candle[] } | null;
    return x && x.day === day && Array.isArray(x.c) ? x.c : [];
  } catch {
    return [];
  }
};
const saveCandles = (name: string, day: string, c: Candle[]): void => {
  try {
    // only a handful of names are kept, so the browser's store does not fill up
    const mine = Object.keys(localStorage).filter((k) => k.startsWith(CKEY) && k !== CKEY + name);
    if (mine.length >= 12) mine.slice(0, mine.length - 11).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(CKEY + name, JSON.stringify({ day, c }));
  } catch {
    /* not kept */
  }
};

interface Legend {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  t: string;
}

interface PlanLite {
  long: boolean;
  entryPx: number;
  stop: number;
  t1: { price: number } | null;
  t2: { price: number } | null;
  tooFar?: boolean;
  /** when the server first held this plan today (ms), live day only */
  held?: { since: number } | null;
}
/** the "Where it may turn" layer: for the nearest zones, how often price got that far and how often such a level turned it back (past frequencies) */
interface RxZone { price: number; distPct: number; reach: { n: number; pct: number | null }; hold: { n: number; pct: number | null; kind: string } | null }
interface RxView { name: string; days: number; up: RxZone[]; down: RxZone[]; retrace?: { up: boolean; levels: { pct: number; price: number; reach: { n: number; pct: number | null } }[] } }
interface ZoneLite {
  price: number;
  strength: number;
  loP?: number;
  hiP?: number;
}

interface ConsLite {
  outcome: string;
  deadZoneBand: { lo: number; hi: number; broken: unknown } | null;
  score: ScoreResult;
}

const LAYER_DEFS = [
  ['levels', '9:15 levels'],
  ['walls', 'OI walls + bars'],
  ['flow', 'OI + OBV'],
  ['range', 'Day range'],
  ['dead', 'Dead zone'],
  ['zones', 'Support / resistance'],
  ['trade', 'Trade plan'],
  ['prob', 'Level odds'],
  ['react', 'Reach chance'],
  ['fut', 'Futures strip'],
  ['score', 'Score strip'],
  ['events', 'Move markers'],
  ['futpanel', 'Futures panel'],
  ['profile', 'Volume profile'],
  ['vwap', 'VWAP'],
  ['prevday', 'Previous day high / low'],
  ['obv', 'OBV by strike'],
] as const;
type Layers = Record<(typeof LAYER_DEFS)[number][0], boolean>;
export type { Layers };
export { LAYER_DEFS };
/** the layers by importance, for the menu: what a trade needs first, then the helpers, then the extras */
export const LAYER_GROUPS: { title: string; keys: (typeof LAYER_DEFS)[number][0][] }[] = [
  { title: 'Essential', keys: ['trade', 'levels', 'zones', 'dead'] },
  { title: 'Useful', keys: ['react', 'walls', 'range', 'prob', 'score', 'vwap', 'prevday', 'profile'] },
  { title: 'Extra', keys: ['obv', 'flow', 'fut', 'events', 'futpanel'] },
];
export const LAYERS_KEY = 'groot.cv.layers';
function readLayers(): Layers {
  const all: Layers = { levels: true, walls: true, flow: true, range: true, dead: true, zones: true, trade: true, prob: true, react: true, fut: true, score: true, events: false, futpanel: false, profile: false, vwap: false, prevday: false, obv: false };
  try {
    return { ...all, ...(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? '{}') as Partial<Layers>) };
  } catch {
    return all;
  }
}

function useMarketGuard(name: string, day: string): boolean | null {
  const nse = !isMcxName(name);
  const [g, setG] = useState<boolean | null>(null);
  useOnDemand(async () => {
    setG(null);
    if (!nse) return;
    const o = await api<{ marketSignal: string }>(`/finalverdict?name=${encodeURIComponent(name)}&day=${day}${asOfQuery()}`).catch(() => null);
    setG(o ? o.marketSignal === 'NO TRADE' : null);
  }, [name, day]);
  return g;
}

interface ExtraLine {
  price: number;
  title: string;
  color: string;
  dashed?: boolean;
}

export function ChartPage({ name, day: dayArg, go, dark, embedded = false, layersIn, onName, active = false, showOi = true, onActive, short = false, onDetails }: { name: string | null; day: string | null; go: (p: string) => void; dark: boolean; embedded?: boolean; showOi?: boolean; layersIn?: Layers; onName?: (n: string) => void; active?: boolean; onActive?: () => void; short?: boolean; onDetails?: () => void }) {
  const [oi, setOi] = useState<OiAnalysis | null>(null);
  const answer = useAnswer(name ?? 'NIFTY 50');
  const [whyOpen, setWhyOpen] = useState(false);
  const oiSig = useRef({ h: '', changedAt: 0 });
  const [oiStamp, setOiStamp] = useState<{ at: number; changedAt: number } | null>(null);
  const [cons, setCons] = useState<ConsLite | null>(null);
  const [plan, setPlan] = useState<PlanLite | null>(null);
  const [zones, setZones] = useState<ZoneLite[]>([]);
  const [ownLayers, setLayers] = useState<Layers>(readLayers);
  const layers = layersIn ?? ownLayers;
  const [cmds, setCmds] = useState<string[]>([]);
  const [lp, setLp] = useState<Record<string, number | null> | null>(null);
  const [rx, setRx] = useState<RxView | null>(null);
  const [fut, setFut] = useState<{ t: string; remark: string; dir: number }[]>([]);
  const futEl = useRef<HTMLCanvasElement>(null);
  const scEl = useRef<HTMLCanvasElement>(null);
  const rrEl = useRef<HTMLCanvasElement>(null);
  const [sc, setSc] = useState<{ t: string; total: number }[]>([]);
  const [clock, setClock] = useState(0);
  const [moves, setMoves] = useState<Marker[]>([]);
  const [note, setNote] = useState<Marker[]>([]);
  // the markers of the candle under the pointer, and which side of the chart leaves it uncovered
  const [hover, setHover] = useState<{ list: Marker[]; right: boolean } | null>(null);
  const movesRef = useRef<Marker[]>([]);
  movesRef.current = layers.events ? moves : [];
  const [insight, setInsight] = useState<InsightTab | null>(null);
  const [futNow, setFutNow] = useState<FutData | null>(null);
  // the strike panel shows either today's bars or the movie of open interest through the day (the choice is remembered)
  const [oiView, setOiView] = useState<'bars' | 'movie' | 'fut'>(() => { try { const v = localStorage.getItem('groot.cv.oiview'); return v === 'movie' || v === 'fut' ? v : 'bars'; } catch { return 'bars'; } });
  // folded or open is remembered; a short window has its own choice and starts folded, so the chart keeps its height
  const foldKey = short ? 'groot.cv.oishut.short' : 'groot.cv.oishut';
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const oiShut = folds[foldKey] ?? ((): boolean => { try { const v = localStorage.getItem(foldKey); return v == null ? short : v === '1'; } catch { return short; } })();
  const foldOi = (): void => { setFolds({ ...folds, [foldKey]: !oiShut }); try { localStorage.setItem(foldKey, oiShut ? '0' : '1'); } catch { /* not remembered */ } };
  const [ffShut, setFfShut] = useState<boolean>(() => { try { return localStorage.getItem('groot.cv.ffshut') === '1'; } catch { return false; } });
  const foldFf = (): void => { setFfShut(!ffShut); try { localStorage.setItem('groot.cv.ffshut', ffShut ? '0' : '1'); } catch { /* not remembered */ } };
  const pickOiView = (v: 'bars' | 'movie' | 'fut'): void => { if (oiShut) foldOi(); setOiView(v); try { localStorage.setItem('groot.cv.oiview', v); } catch { /* not remembered */ } };
  // the positional (daily-chart) view at the previous close, and whether its levels are open
  const [daily, setDaily] = useState<DailyView | null>(null);
  const [dailyOpen, setDailyOpen] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candleS = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volS = useRef<ISeriesApi<'Histogram'> | null>(null);
  const lines = useRef<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']>[]>([]);
  const labels = useRef<{ price: number; title: string; color: string }[]>([]);
  const lbEl = useRef<HTMLCanvasElement>(null);
  const lbWidth = useRef(0);
  const [lbVer, setLbVer] = useState(0);
  const [names, setNames] = useState<Record<string, number>>({});
  const [candles, setCandles] = useState<Candle[]>([]);
  const lastClose = useRef(0);
  lastClose.current = candles.length ? candles[candles.length - 1]![4] : 0;
  const [scanItem, setScanItem] = useState<ScanItem | null>(null);
  const [legend, setLegend] = useState<Legend | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const sym = name ?? 'NIFTY 50';
  const day = dayArg ?? dayFor(sym);
  const isCmd = cmds.includes(sym);
  const ms = marketState(Date.now(), isCmd); // a commodity chart keeps running through the evening session
  // a snapshot time freezes the chart: no live candles on top of it
  const live = ms.open && day === dayFor(sym) && !getSnapshot();
  const stream = useLiveTicks(names[sym] ? [names[sym]] : [], live);
  // past counts for the plan's own distances, shown on its lines; asked once per plan
  const oddsQ = useLive<OddsReply>(plan?.t1
    ? `/insight/entryodds?name=${encodeURIComponent(sym)}&day=${day}${asOfQuery()}&long=${plan.long ? 1 : 0}&price=${plan.entryPx}&entry=${plan.entryPx}&stop=${plan.stop}&t1=${plan.t1.price}${plan.t2 ? `&t2=${plan.t2.price}` : ''}`
    : '/health', 900000); // no plan: nothing to count
  const oddsReply = oddsQ.data;
  const planState = usePlanStatus(sym);
  const t1Ref = useRef<number | null>(null);
  t1Ref.current = layers.trade ? plan?.t1?.price ?? null : null;
  const oddsNote = oddsWhy(oddsReply, oddsQ.err);
  const tick = names[sym] ? stream.ticks[names[sym]!] : undefined;
  // the official previous close (the daily candle), the figure the broker measures the day's change from
  const [prevDay, setPrevDay] = useState<{ key: string; close: number; high: number; low: number; official: number | null } | null>(null);
  const lastC = useRef<{ time: UTCTimestamp; open: number; high: number; low: number; close: number } | null>(null);

  useEffect(() => {
    universe().then((u) => setNames(u.names)).catch(() => undefined);
    api<{ names: string[] }>('/commodities').then((r) => setCmds(r.names)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!cmds.includes(sym) || names[sym]) return;
    api<{ token: number; zone: string; open: number; ltp: number; strikeMap: { ustrikeOne: number; ustrikeTwo: number; bstrikeOne: number; bstrikeTwo: number } }>(`/commodity?name=${encodeURIComponent(sym)}&day=${day}${asOfQuery()}`)
      .then((c) => {
        setNames((n) => ({ ...n, [sym]: c.token }));
        setScanItem({ zone: c.zone as ScanItem['zone'], ast: c.strikeMap.ustrikeTwo, aso: c.strikeMap.ustrikeOne, bso: c.strikeMap.bstrikeOne, bst: c.strikeMap.bstrikeTwo, anchor: c.open, close: c.ltp, stepKnown: true });
      })
      .catch(() => undefined);
  }, [cmds, sym, day, names]);
  const token = names[sym];
  const options = useMemo(() => {
    const all = Object.keys(names).sort();
    return [...DEFAULT_NAMES.filter((n) => names[n]), ...cmds, ...all.filter((n) => !DEFAULT_NAMES.includes(n) && !cmds.includes(n))];
  }, [names, cmds]);

  // the chart itself: created once, restyled when the theme changes
  useEffect(() => {
    if (!el.current) return;
    // The TradingView logo is off; the licence's attribution notice and link are on the Help page instead.
    // TradingView Lightweight Charts™ Copyright (c) 2023 TradingView, Inc. https://www.tradingview.com/
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: css('--muted'), attributionLogo: false, fontFamily: 'inherit', fontSize: window.innerWidth > 760 ? 12 : 9 },
      grid: { vertLines: { color: css('--grid') }, horzLines: { color: css('--grid') } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: css('--line') },
      timeScale: { borderColor: css('--line'), timeVisible: true, secondsVisible: false },
      handleScale: { axisPressedMouseMove: true },
    });
    chart.current = c;
    // in the multi-chart view the mouse wheel scrolls the page: without this, scrolling down zoomed whichever chart was under the pointer to a few huge candles. Ctrl + wheel (or a pinch on a trackpad) zooms.
    const host = el.current;
    const wheel = (e: WheelEvent): void => { if (embedded && !e.ctrlKey) e.stopPropagation(); };
    host.addEventListener('wheel', wheel, { capture: true, passive: true });
    candleS.current = c.addCandlestickSeries({ upColor: css('--up'), downColor: css('--dn'), borderVisible: false, wickUpColor: css('--up'), wickDownColor: css('--dn'),
      // keep target 1 on screen, unless it is so far that it would flatten the candles
      autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
        const r = orig();
        const p = t1Ref.current;
        const range = r?.priceRange;
        if (!r || !range || p == null) return r;
        const span = range.maxValue - range.minValue;
        if (p < range.minValue - span || p > range.maxValue + span) return r;
        return { ...r, priceRange: { minValue: Math.min(range.minValue, p), maxValue: Math.max(range.maxValue, p) } };
      },
    });
    volS.current = c.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
    c.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    c.priceScale('right').applyOptions({ scaleMargins: { top: 0.08, bottom: 0.18 } });
    // a tap on a marked candle shows what changed there
    c.subscribeClick((p) => {
      if (!p.time) return setNote([]);
      const t = new Date((p.time as number) * 1000).toISOString().slice(11, 16);
      setNote(movesRef.current.filter((m) => m.t === t));
    });
    c.subscribeCrosshairMove((p) => {
      const at = p.time ? new Date((p.time as number) * 1000).toISOString().slice(11, 16) : '';
      const here = at ? movesRef.current.filter((m) => m.t === at) : [];
      const right = (p.point?.x ?? 0) < (el.current?.clientWidth ?? 0) / 2;
      setHover((h) => (!here.length ? null : h && h.list[0] === here[0] && h.right === right ? h : { list: here, right }));
      const d = p.seriesData.get(candleS.current as ISeriesApi<'Candlestick'>) as { open: number; high: number; low: number; close: number } | undefined;
      if (!d || !p.time) return setLegend(null);
      const v = (p.seriesData.get(volS.current as ISeriesApi<'Histogram'>) as { value: number } | undefined)?.value ?? 0;
      const t = new Date((p.time as number) * 1000).toISOString().slice(11, 16); // the axis already carries the IST offset
      setLegend({ o: d.open, h: d.high, l: d.low, c: d.close, v, t });
    });
    return () => {
      host.removeEventListener('wheel', wheel, { capture: true });
      c.remove();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    c.applyOptions({ layout: { textColor: css('--muted') }, grid: { vertLines: { color: css('--grid') }, horzLines: { color: css('--grid') } }, rightPriceScale: { borderColor: css('--line') }, timeScale: { borderColor: css('--line') } });
    candleS.current?.applyOptions({ upColor: css('--up'), downColor: css('--dn'), wickUpColor: css('--up'), wickDownColor: css('--dn') });
  }, [dark]);

  const loadCandles = async () => {
    if (!token) return;
    try {
      let c = await history(token, `${addDays(day, -3)} 09:00:00`, `${day} ${isCmd ? '23:59:00' : '15:30:00'}`);
      const snap = getSnapshot();
      // a snapshot time stops the chart there too (candles of earlier days are untouched)
      if (snap) c = c.filter((k) => String(k[0]).slice(0, 10) < day || String(k[0]).slice(11, 16) <= snap);
      // one session on the chart (as the userscript's chart does); the earlier days only feed the levels
      const lastDay = c.length ? String(c[c.length - 1]![0]).slice(0, 10) : day;
      const one = c.filter((k) => String(k[0]).slice(0, 10) === lastDay);
      const shownNow = one.length ? one : c;
      setCandles(shownNow);
      if (!snap) saveCandles(sym, day, shownNow);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    // what was last seen for this name and day shows at once, while the fresh candles are read
    const kept = getSnapshot() ? [] : savedCandles(sym, day);
    setLoading(!kept.length);
    setCandles(kept);
    // a price scale the user dragged stays fixed: a new instrument (a different price range) must start automatic again, or its candles sit off the screen
    chart.current?.priceScale('right').applyOptions({ autoScale: true });
  }, [sym, day]);
  usePoll(loadCandles, live ? (stream.state === 'live' ? 60000 : 10000) : 600000, Boolean(token));
  const shownDay = candles.length ? String(candles[candles.length - 1]![0]).slice(0, 10) : null;
  useEffect(() => {
    if (!token || !shownDay) return;
    let stale = false;
    history(token, `${addDays(shownDay, -12)} 00:00:00`, `${shownDay} 23:59:59`, 'day')
      .then((c) => {
        const l = c.filter((k) => String(k[0]).slice(0, 10) < shownDay).slice(-1)[0];
        const own = c.find((k) => String(k[0]).slice(0, 10) === shownDay);
        if (!stale && l) setPrevDay({ key: `${token}|${shownDay}`, close: l[4], high: l[2], low: l[3], official: own ? own[4] : null });
      })
      .catch(() => undefined);
    return () => { stale = true; };
  }, [token, shownDay]);

  // everything drawn on the chart besides the candles (on load and on Refresh). Each part is asked for on its own: one slow or failed request must
  // never leave the others blank. A failed one is tried once more, and the option chain says why when it still fails.
  const shownKey = useRef('');
  const [oiErr, setOiErr] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [insetShut, setInsetShut] = useState(() => window.innerWidth < 700);
  useOnDemand(async () => {
    void loadCandles();
    const q = `name=${encodeURIComponent(sym)}&day=${day}${asOfQuery()}`;
    // an answer is dropped only when the chart has moved to another name or time, not because a newer refresh started
    shownKey.current = q;
    const current = (): boolean => shownKey.current === q;
    setOiErr(null);
    const part = <T,>(path: string, use: (v: T) => void, failed?: (why: string) => void): void => {
      void api<T>(path)
        .catch(async () => {
          await new Promise((r) => window.setTimeout(r, 4000));
          return api<T>(path);
        })
        .then((v) => { if (current()) use(v); })
        .catch((e: unknown) => { if (current()) failed?.(e instanceof Error ? e.message : String(e)); });
    };
    part<OiAnalysis>(`/oi?${q}`, (o) => {
      if (o.name !== sym) return;
      setOi(o);
      const h = JSON.stringify(o.rows);
      const n = Date.now();
      if (oiSig.current.h !== h) oiSig.current = { h, changedAt: n };
      setOiStamp({ at: n, changedAt: oiSig.current.changedAt });
    }, setOiErr);
    part<ConsLite>(`/consensus?${q}`, setCons);
    part<{ ok: boolean; plan: PlanLite | null }>(`/outlook?${q}`, (o) => setPlan(o.ok ? o.plan : null));
    part<{ zones: ZoneLite[] }>(`/levels?${q}`, (r) => setZones(r.zones ?? []));
    part<FutData>(`/futures?${q}`, (f) => setFutNow(f.name === sym && f.quote ? f : null));
    part<DailyView>(`/insight/daily?${q}`, (v) => setDaily(v.name === sym ? v : null));
    part<Record<string, number | null>>(`/levelprob?${q}`, setLp);
    if (layers.react) part<RxView>(`/reaction?${q}`, (r) => setRx(r.name === sym ? r : null));
    part<{ points: { t: string; remark: string; dir: number }[] }>(`/futures/series?${q}`, (r) => setFut(r.points ?? []));
    // the slowest answer of all (every 5-minute slot is scored): asked for only when the score strip is shown
    if (layers.score) part<{ points: { t: string; total: number }[] }>(`/scoreseries?${q}`, (r) => setSc(r.points));
    if (layers.events) part<{ name: string; markers: Marker[] }>(`/insight/markers?${q}`, (r) => setMoves(r.name === sym ? r.markers ?? [] : []));
  }, [sym, day, layers.events, layers.react, layers.score, again]);
  const { data: gates } = useLive<{ greens: number; judged: number; live: boolean; v: { call: string; headline: string; dir: number; tone: string; conf: string | null } }>(`/focus?name=${encodeURIComponent(sym)}&day=${day}${asOfQuery()}`, 60000);
  // one answer: whether to act. The price levels come from the plan alone.
  const line = verdictLine({ gates: gates?.v ?? null, plan, voting: (cons as { voting?: number } | null)?.voting ?? null });
  const gateTone = !line ? 'flat' : line.act === 'LONG' ? 'up' : line.act === 'SHORT' ? 'dn' : line.act === 'WAIT' ? 'warn' : 'flat';
  // while the market is open the OI is read again: every 30 seconds with the OI / OBV panel on, every minute for the bars alone
  useEffect(() => {
    if (!live || (!layers.flow && !layers.walls && !layers.obv)) return;
    const q = `name=${encodeURIComponent(sym)}&day=${day}`;
    let on = true;
    const t = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void api<OiAnalysis>(`/oi?${q}`)
        .then((o) => {
          if (!on || o.name !== sym) return;
          setOi(o);
          const h = JSON.stringify(o.rows);
          const n = Date.now();
          if (oiSig.current.h !== h) oiSig.current = { h, changedAt: n };
          setOiStamp({ at: n, changedAt: oiSig.current.changedAt });
        })
        .catch(() => undefined); // the last numbers stay, with their time
    }, layers.flow ? 30_000 : 60_000);
    return () => { on = false; window.clearInterval(t); };
  }, [sym, day, live, layers.flow, layers.walls, layers.obv]);
  useEffect(() => { setMoves([]); setNote([]); setHover(null); setFutNow(null); setDaily(null); setDailyOpen(false); }, [sym, day]);
  // the markers sit on the candle where the change happened: arrows for a direction, a dot for a headline
  useEffect(() => {
    const cs = candleS.current;
    if (!cs) return;
    const have = new Set(candles.map((k) => toTime(k[0])));
    cs.setMarkers(
      (layers.events ? moves : [])
        .map((m) => ({
          time: toTime(`${day}T${m.t}:00+0530`),
          position: m.dir > 0 ? ('belowBar' as const) : ('aboveBar' as const),
          shape: m.dir > 0 ? ('arrowUp' as const) : m.dir < 0 ? ('arrowDown' as const) : ('circle' as const),
          color: m.dir > 0 ? css('--up') : m.dir < 0 ? css('--dn') : css('--accent'),
          text: m.tag,
          size: 0.8,
        }))
        .filter((m) => have.has(m.time)),
    );
  }, [moves, layers.events, candles, day, dark]);
  useEffect(() => {
    setOi(null);
    setCons(null);
    setPlan(null);
    setZones([]);
    setLp(null);
    setFut([]);
    setSc([]);
    if (!cmds.includes(sym)) setScanItem(null);
  }, [sym, day]);
  const toggleLayer = (k: keyof Layers): void =>
    setLayers((l) => {
      const n = { ...l, [k]: !l[k] };
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify(n));
      } catch {
        /* ignore */
      }
      return n;
    });
  const pctOf = (k: string): string => (layers.prob && lp && lp[k] != null ? ` ${lp[k]}%` : '');
  // while the call is WAIT the plan is only a what-if, so its lines and boxes are drawn grey
  const idle = !!(cons && /^WAIT/.test(cons.outcome));
  const todays = useMemo(() => candles.filter((k) => k[0].slice(0, 10) === day), [candles, day]);
  const prof = useMemo(() => (layers.profile ? profileOf(todays) : null), [todays, layers.profile]);
  const vwapS = useRef<ISeriesApi<'Line'> | null>(null);
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    if (!layers.vwap) {
      if (vwapS.current) { c.removeSeries(vwapS.current); vwapS.current = null; }
      return;
    }
    vwapS.current ??= c.addLineSeries({ color: css('--warn'), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    const v = vwapOf(todays);
    vwapS.current.setData(todays.map((k, i) => ({ time: toTime(k[0]), value: v[i]! })));
  }, [todays, layers.vwap, dark]);
  // room kept at the right of the candles for the strike bars (wide screens only)
  const strikeRoom = useRef(0);
  strikeRoom.current = oi && (el.current?.clientWidth ?? 0) >= 700 ? (layers.walls ? 100 : 0) + (layers.obv ? 70 : 0) : 0;

  const extra = useMemo<ExtraLine[]>(() => {
    const out: ExtraLine[] = [];
    if (oi && layers.walls) {
      oi.walls.resistance.forEach((x, i) => out.push({ price: x.strike, title: `R${i + 1}`, color: css('--dn'), dashed: x.tier === 'secondary' }));
      oi.walls.support.forEach((x, i) => out.push({ price: x.strike, title: `S${i + 1}`, color: css('--up'), dashed: x.tier === 'secondary' }));
      if (oi.maxPain) out.push({ price: oi.maxPain.maxPainK, title: 'Max pain', color: css('--muted'), dashed: true });
    }
    const pd = prevDay && prevDay.key.endsWith(`|${day}`) ? prevDay : null;
    if (pd && layers.prevday) {
      out.push({ price: pd.high, title: 'Prev high', color: css('--muted'), dashed: true });
      out.push({ price: pd.low, title: 'Prev low', color: css('--muted'), dashed: true });
    }
    if (prof) {
      out.push({ price: prof.poc, title: 'POC', color: css('--warn') });
      out.push({ price: prof.vah, title: 'Value high', color: css('--warn'), dashed: true });
      out.push({ price: prof.val, title: 'Value low', color: css('--warn'), dashed: true });
    }
    const dz = cons?.deadZoneBand;
    if (dz && layers.dead) {
      out.push({ price: dz.lo, title: 'D↓', color: '#8b5cf6', dashed: true });
      out.push({ price: dz.hi, title: 'D↑', color: '#8b5cf6', dashed: true });
    }
    const t = cons?.score.trend;
    if (t && layers.range) {
      if (t.vixUpper) out.push({ price: t.vixUpper, title: `VIXU${pctOf('pVIXU')}`, color: css('--warn'), dashed: true });
      if (t.vixLower) out.push({ price: t.vixLower, title: `VIXL${pctOf('pVIXL')}`, color: css('--warn'), dashed: true });
      out.push({ price: t.prevPrice, title: 'Prev close', color: css('--muted'), dashed: true });
    }
    if (plan && layers.trade) {
      const c = idle ? css('--muted') : plan.long ? css('--up') : css('--dn');
      const po = planOdds(oddsReply, Math.abs(plan.entryPx - plan.stop));
      out.push({ price: plan.entryPx, title: `ENTRY ${nfi(plan.entryPx)}${plan.tooFar ? ' · TOO FAR' : poorPlan(plan.entryPx, plan.stop, plan.t1?.price ?? null) ? ' · SKIP: target too small' : po ? ` · odds ${po.entry}` : plan.t1 ? ` · odds n/a: ${oddsNote}` : ' · no target'}`, color: c });
      out.push({ price: plan.stop, title: `EXIT ${nfi(plan.stop)}${po ? ` · ${po.stop}% hit` : ''}`, color: idle ? css('--muted') : css('--dn'), dashed: true });
      if (plan.t1) out.push({ price: plan.t1.price, title: `TARGET 1 ${nfi(plan.t1.price)}${po ? ` · ${po.t1}% hit` : ''}${po && po.t2 != null && po.t2 < 25 && po.t1 >= 25 ? ' · book all here' : ''}`, color: idle ? css('--muted') : css('--up'), dashed: true });
      if (plan.t2) out.push({ price: plan.t2.price, title: `TARGET 2 ${nfi(plan.t2.price)}${po && po.t2 != null ? ` · ${po.t2}% hit` : ''}`, color: idle ? css('--muted') : css('--up'), dashed: true });
    }
    if (layers.zones) {
      // the strongest zones only (strength 3 or more), so the chart stays readable
      for (const z of zones) if (z.strength >= 3) out.push({ price: z.price, title: `Zone ${'●'.repeat(Math.min(5, Math.round(z.strength)))}`, color: css('--accent'), dashed: true });
    }
    if (rx && layers.react) {
      // plain words: the arrow says above or below, the % is how often price got that far on past days
      const odds = (z: RxZone): string => `${z.reach.pct == null ? '' : `${z.reach.pct}% reach`}${z.hold && z.hold.pct != null ? `, ${z.hold.pct}% turn` : z.hold && (z.hold.kind === 'OI wall' || z.hold.kind === 'Max pain') && z.hold.n < 8 ? `, turn ${z.hold.n}/8 recorded` : ''}`;
      const lab = (z: RxZone, up: boolean): string => `${up ? '▲' : '▼'} ${nfi(z.price)}${odds(z) ? ` · ${odds(z).replace(/^, /, '')}` : ''}`;
      // a zone that sits on a line already drawn (entry, target, wall...) adds its figures to that label instead of drawing a second one on top
      const put = (z: RxZone, up: boolean): void => {
        const same = out.find((l) => Math.abs(l.price - z.price) <= z.price * 0.0003);
        // a plan line already carries its own figure; a second percentage beside it would only confuse
        if (same) same.title = /^(ENTRY|EXIT|TARGET)/.test(same.title) && /hit|odds|no target|TOO FAR/.test(same.title) ? same.title : odds(z) ? `${same.title} · ${odds(z).replace(/^, /, '')}` : same.title;
        else out.push({ price: z.price, title: lab(z, up), color: css(up ? '--dn' : '--up'), dashed: true });
      };
      rx.up.forEach((z) => put(z, true));
      rx.down.forEach((z) => put(z, false));
      // pullback levels of today's move (38 / 50 / 62 percent), with how often price went that far from now on past days
      for (const l of rx.retrace?.levels ?? []) out.push({ price: l.price, title: `PULLBACK ${l.pct}% ${nfi(l.price)}${l.reach.pct != null ? ` · ${l.reach.pct}% reach` : ''}`, color: css('--accent'), dashed: true });
    }
    return out;
  }, [rx, layers.react, oi, cons, plan, zones, lp, layers.prob, layers.walls, layers.dead, layers.range, layers.trade, layers.zones, dark, idle, oddsReply, oddsNote, prof, prevDay, layers.prevday, day]);


  // 9:15 levels of this name for the day
  useEffect(() => {
    if (cmds.includes(sym)) return;
    setScanItem(null);
    api<ScanState>(`/scan915?day=${day}`).then((s) => setScanItem(s.items[sym] ?? null)).catch(() => undefined);
  }, [sym, day, cmds]);

  // the futures remark after each candle, as a coloured strip above the time axis
  useEffect(() => {
    const cv = futEl.current;
    const host = el.current;
    if (!cv || !host) return;
    let lastKey = '';
    const draw = (): void => {
      const c = chart.current;
      const g = cv.getContext('2d');
      if (!c || !g) return;
      const w = host.clientWidth;
      const pts = layers.fut ? fut : [];
      const xs = pts.map((p) => c.timeScale().timeToCoordinate(toTime(`${day}T${p.t.length > 5 ? p.t.slice(-5) : p.t}:00+0530`)));
      const key = `${w}|${pts.length}|${xs.map((x) => (x == null ? 'n' : Math.round(x))).join(',')}|${dark}`;
      if (key === lastKey) return;
      lastKey = key;
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr);
      cv.height = 18 * dpr;
      cv.style.width = `${cv.width / dpr}px`;
      cv.style.height = '18px';
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, 18);
      const sp = Math.max(2, c.timeScale().options().barSpacing ?? 6);
      pts.forEach((p, i) => {
        const x = xs[i];
        if (x == null || x < 0 || x > w) return;
        g.fillStyle = p.dir > 0 ? css('--up') : p.dir < 0 ? css('--dn') : css('--line');
        // touching blocks, so one reading looks like one bar
        g.fillRect(x - sp / 2, 1, Math.max(1, sp + 0.6), 16);
      });
      g.font = '700 10px system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      for (const r of runs(pts, (p) => p.remark)) {
        const x0 = xs[r.from];
        const x1 = xs[r.to];
        if (x0 == null || x1 == null) continue;
        const left = Math.max(0, x0 - sp / 2);
        const right = Math.min(w, x1 + sp / 2);
        const text = futWords(r.key);
        if (g.measureText(text).width + 10 > right - left) continue;
        g.fillStyle = pts[r.from]!.dir ? '#fff' : css('--text');
        g.fillText(text, (left + right) / 2, 9.5);
      }
    };
    draw();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') draw(); }, 300);
    return () => window.clearInterval(t);
  }, [fut, layers.fut, day, dark]);

  // the instrument score after each time slot (bars up for bullish, down for bearish), and the shaded risk / reward boxes
  useEffect(() => {
    const host = el.current;
    const sCv = scEl.current;
    const rCv = rrEl.current;
    if (!host || !sCv || !rCv) return;
    let lastKey = '';
    const size = (cv: HTMLCanvasElement, h: number): CanvasRenderingContext2D | null => {
      const w = host.clientWidth;
      if (cv === rCv) { cv.style.top = `${host.offsetTop}px`; cv.style.left = `${host.offsetLeft}px`; }
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${cv.width / dpr}px`;
      cv.style.height = `${cv.height / dpr}px`;
      const g = cv.getContext('2d');
      g?.setTransform(dpr, 0, 0, dpr, 0, 0);
      g?.clearRect(0, 0, w, h);
      return g;
    };
    const draw = (): void => {
      const c = chart.current;
      const cs = candleS.current;
      if (!c || !cs) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      const pts = layers.score ? sc : [];
      const xs = pts.map((p) => c.timeScale().timeToCoordinate(toTime(`${day}T${p.t}:00+0530`)));
      const ys = plan && layers.trade ? [plan.entryPx, plan.stop, plan.t1?.price, plan.t2?.price].map((v) => (v == null ? null : cs.priceToCoordinate(v))) : [];
      // the moment the plan was first made today, as a vertical line (live day only)
      let xp: number | null = null;
      let hm = '';
      if (plan?.held?.since && layers.trade) {
        const m = Math.floor(((plan.held.since + 19800000) % 86400000) / 300000) * 5;
        hm = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        xp = c.timeScale().timeToCoordinate(toTime(`${day}T${hm}:00+0530`));
      }
      // where each warning happened
      const marks = (layers.trade ? planState.view?.events ?? [] : []).map((ev) => {
        const m = Math.floor((Number(ev.t.slice(0, 2)) * 60 + Number(ev.t.slice(3, 5))) / 5) * 5;
        const at = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        return { x: c.timeScale().timeToCoordinate(toTime(`${day}T${at}:00+0530`)), ev, n: 1 };
      }).reduce<Array<{ x: number | null; ev: { t: string; status: string }; n: number }>>((out, m) => {
        // the same warning repeated on later refreshes is one mark at its first time, with a count
        const last = out[out.length - 1];
        if (last && last.ev.status === m.ev.status) last.n += 1;
        else out.push(m);
        return out;
      }, []);
      // where two prices sit on screen: the shading is redrawn whenever the price scale moves or stretches
      const ref = lastClose.current || prof?.lo || 0;
      const scale = `${cs.priceToCoordinate(ref)?.toFixed(1)},${cs.priceToCoordinate(ref * 1.01)?.toFixed(1)}`;
      const key = `${scale}|${marks.map((m) => (m.x == null ? 'n' : Math.round(m.x))).join(',')}|${xp == null ? 'n' : Math.round(xp)}|${w}|${h}|${host.offsetTop}|${Math.round(lbWidth.current)}|${pts.length}|${xs.map((x) => (x == null ? 'n' : Math.round(x))).join(',')}|${ys.map((y) => (y == null ? 'n' : Math.round(y))).join(',')}|${dark}`;
      if (key === lastKey) return;
      lastKey = key;
      const g = size(sCv, 36);
      if (g) {
        // one bar per score slot: as wide as the candles it covers (a 5-minute slot is one candle, a 15-minute MCX slot is three), with a gap between bars
        const mins = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
        const stepMin = pts.length > 1 ? Math.max(5, mins(pts[1]!.t) - mins(pts[0]!.t)) : 5;
        const sp = Math.max(2, (c.timeScale().options().barSpacing ?? 6) * (stepMin / 5));
        g.fillStyle = css('--line');
        g.fillRect(0, 18, w, 1);
        pts.forEach((p, i) => {
          const x = xs[i];
          if (x == null || x < -sp || x > w + sp) return;
          const hh = Math.min(17, (Math.abs(p.total) / 8) * 17);
          g.fillStyle = p.total > 0.5 ? css('--up') : p.total < -0.5 ? css('--dn') : css('--muted');
          g.fillRect(x - sp / 2 + 1, p.total >= 0 ? 18 - hh : 19, Math.max(1, sp - 2), Math.max(1.5, hh));
        });
      }
      const r = size(rCv, h);
      if (r && xp != null && xp > 0 && xp < w) {
        r.save();
        r.setLineDash([4, 4]);
        r.strokeStyle = css('--muted');
        r.lineWidth = 1;
        r.beginPath();
        r.moveTo(Math.round(xp) + 0.5, 0);
        r.lineTo(Math.round(xp) + 0.5, h);
        r.stroke();
        r.restore();
        r.font = '600 10px system-ui, sans-serif';
        r.fillStyle = css('--muted');
        r.fillText(`plan made ${hm}`, Math.min(w - 60, Math.round(xp) + 4), 12);
      }
      if (r) {
        marks.forEach((m, k) => {
          if (m.x == null || m.x < 0 || m.x > w) return;
          const color = m.ev.status === 'PROTECT PROFIT' || m.ev.status === 'BOOK SOME?' ? css('--accent') : m.ev.status === 'GOING AGAINST YOU' ? '#f97316' : css('--dn');
          const y = 26 + (k % 3) * 14;
          r.fillStyle = color;
          r.beginPath();
          r.moveTo(m.x - 5, y - 8);
          r.lineTo(m.x + 5, y - 8);
          r.lineTo(m.x, y);
          r.fill();
          r.font = '600 10px system-ui, sans-serif';
          r.fillText(m.n > 1 ? `${m.ev.status} (since ${m.ev.t.slice(0, 5)})` : m.ev.status, Math.min(w - 170, m.x + 7), y - 1);
        });
      }
      // shaded, named bands behind everything else: value area, dead zone, resistance and support
      if (r) {
        const right = w - (chart.current?.priceScale('right').width() ?? 0);
        let lastY = -100;
        const band = (lo: number, hi: number, color: string, alpha: number, name: string): void => {
          const a = cs.priceToCoordinate(hi);
          const b = cs.priceToCoordinate(lo);
          if (a == null || b == null) return;
          const top = Math.min(a, b);
          const height = Math.max(9, Math.abs(b - a));
          if (top > h - 30 || top + height < 0) return;
          r.fillStyle = color;
          r.globalAlpha = alpha;
          r.fillRect(0, top, right, height);
          r.globalAlpha = 1;
          // two bands at one price would write their names over each other
          const y = Math.max(10, top + 9);
          r.font = '700 10px system-ui, sans-serif';
          r.fillText(name, Math.abs(y - lastY) < 11 ? 96 : 6, y);
          lastY = y;
        };
        if (prof) band(prof.val, prof.vah, css('--warn'), 0.07, 'VALUE AREA');
        const dead = cons?.deadZoneBand;
        if (dead && !dead.broken && layers.dead) band(dead.lo, dead.hi, '#8b5cf6', 0.12, 'DEAD ZONE');
        const at = lastClose.current;
        if (layers.zones && at) {
          for (const z of zones) {
            if (z.strength < 3) continue;
            const res = z.price > at;
            band(z.loP ?? z.price, z.hiP ?? z.price, css(res ? '--dn' : '--up'), 0.13, `${res ? 'RES' : 'SUP'} ${Math.round(z.strength)}`);
          }
        }
      }
      // the day's volume at each price, along the left edge; the value area is drawn stronger
      if (r && prof) {
        const top = Math.max(...prof.vol);
        const full = Math.min(150, w * 0.2);
        r.fillStyle = css('--warn');
        prof.vol.forEach((v, i) => {
          const a = cs.priceToCoordinate(prof.lo + i * prof.bin);
          const b = cs.priceToCoordinate(prof.lo + (i + 1) * prof.bin);
          if (a == null || b == null || !v) return;
          const mid = prof.lo + (i + 0.5) * prof.bin;
          r.globalAlpha = mid >= prof.val && mid <= prof.vah ? 0.32 : 0.15;
          r.fillRect(0, Math.min(a, b), (v / top) * full, Math.max(1, Math.abs(a - b) - 1));
        });
        r.globalAlpha = 1;
      }
      // strikes: open interest and OBV at each strike price, beside the price labels (on the left on a narrow screen)
      if (r && oi && oi.name === sym && oi.rows.length > 0 && (layers.walls || layers.obv)) {
        const n = (v: string | number | null): number => parseFloat(String(v ?? 0).replace(/,/g, '')) || 0;
        const wide = w >= 700;
        const axisW = chart.current?.priceScale('right').width() ?? 0;
        const right = w - axisW - lbWidth.current - 16;
        const oiW = layers.walls ? 70 : 0;
        const oiX = wide ? right - oiW - 28 : 0;
        const obvMid = wide ? oiX - 40 : (layers.walls ? 130 : 0) + 34;
        const maxOi = Math.max(...oi.rows.flatMap((x) => [n(x.oiCE), n(x.oiPE)]), 1);
        const maxObv = Math.max(...oi.rows.flatMap((x) => [Math.abs(n(x.obvCE)), Math.abs(n(x.obvPE))]), 1);
        r.font = '600 9px system-ui, sans-serif';
        r.textBaseline = 'middle';
        for (const x of oi.rows) {
          const y = cs.priceToCoordinate(n(x.strike));
          if (y == null || y < 10 || y > h - 40) continue;
          if (layers.walls) {
            ([[x.oiCE, x.chgCE, css('--dn'), -6], [x.oiPE, x.chgPE, css('--up'), 1]] as const).forEach(([total, chg, color, off]) => {
              const len = (n(total) / maxOi) * oiW;
              const added = Math.min(len, (Math.abs(n(chg)) / maxOi) * oiW);
              r.fillStyle = color;
              r.globalAlpha = 0.22;
              r.fillRect(oiX, y + off, len, 5);
              // the solid end is what was added today; an outline is what was taken off
              r.globalAlpha = 0.8;
              if (n(chg) >= 0) r.fillRect(oiX + len - added, y + off, added, 5);
              else { r.strokeStyle = color; r.strokeRect(oiX + len + 0.5, y + off + 0.5, added, 4); }
              r.globalAlpha = 1;
              r.fillText(`${n(chg) > 0 ? '+' : ''}${chg}`, oiX + len + (n(chg) < 0 ? added : 0) + 4, y + off + 3);
            });
          }
          if (layers.obv) {
            // OBV: right of the middle line is buying, left is selling; calls above, puts below
            ([[x.obvCE, css('--dn'), -6], [x.obvPE, css('--up'), 1]] as const).forEach(([v, color, off]) => {
              const len = (n(v) / maxObv) * 30;
              r.fillStyle = color;
              r.globalAlpha = 0.75;
              r.fillRect(Math.min(obvMid, obvMid + len), y + off, Math.abs(len), 5);
              r.globalAlpha = 1;
            });
            r.fillStyle = css('--muted');
            r.fillRect(obvMid, y - 7, 1, 14);
          }
        }
        r.textBaseline = 'alphabetic';
      }
      if (r && plan && ys[0] != null && ys[1] != null) {
        const [e, st, t1, t2] = ys as (number | null)[];
        const axisW = chart.current?.priceScale('right').width() ?? 0;
        const bw = Math.max(70, lbWidth.current + 8);
        const x0 = Math.max(0, w - axisW - bw - 4);
        const box = (a: number, b: number, color: string, label: string): void => {
          r.globalAlpha = 0.16;
          r.fillStyle = color;
          r.fillRect(x0, Math.min(a, b), bw, Math.abs(b - a));
          r.globalAlpha = 1;
          r.fillStyle = color;
          r.font = '600 10px system-ui, sans-serif';
          r.fillText(label, x0 + 6, Math.min(a, b) + 12);
        };
        const risk = Math.abs(plan.entryPx - plan.stop) || 1;
        box(e!, st!, idle ? css('--muted') : css('--dn'), 'Risk');
        if (t1 != null && plan.t1) box(e!, t1, idle ? css('--muted') : css('--up'), `T1 ${(Math.abs(plan.t1.price - plan.entryPx) / risk).toFixed(1)}R`);
        if (t2 != null && plan.t2) box(t1 ?? e!, t2, idle ? css('--muted') : css('--up'), `T2 ${(Math.abs(plan.t2.price - plan.entryPx) / risk).toFixed(1)}R`);
      }
    };
    draw();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') draw(); }, 300);
    return () => window.clearInterval(t);
  }, [sc, plan, layers.score, layers.trade, layers.walls, layers.obv, layers.zones, layers.dead, zones, cons, prof, oi, sym, day, dark, idle, planState.view]);

  // seconds to the next 5-minute candle while the market is open
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => setClock((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [live]);
  const nextIn = ((): string | null => {
    if (!live) return null;
    void clock;
    const left = 300 - (Math.floor(Date.now() / 1000) % 300);
    return `next candle ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  })();

  // price labels of the level lines: one column beside the price scale, pushed apart (never overlapping), with a short leader when moved
  useEffect(() => {
    const host = el.current;
    const cv = lbEl.current;
    if (!host || !cv) return;
    let lastKey = '';
    // pointing at (or tapping) a label with "+n" lists every line it stands for
    let point: { x: number; y: number } | null = null;
    let boxes: { x: number; y: number; w: number; all: string[]; color: string }[] = [];
    const draw = (): void => {
      const cs = candleS.current;
      const c = chart.current;
      if (!cs || !c) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      const axisW = c.priceScale('right').width();
      const placed = labels.current
        .map((l) => ({ ...l, y: cs.priceToCoordinate(l.price) }))
        .filter((l) => l.y != null && l.y > 6 && l.y < h - 30)
        .map((l) => ({ ...l, y: l.y as number }));
      // too many labels bury the candles: nearby ones share a label and only those nearest the price are named
      const lastY = lastClose.current ? cs.priceToCoordinate(lastClose.current) : null;
      const items = thinLabels(placed, lastY, w < 700, h < 420);
      const key = `${strikeRoom.current}|${w}|${h}|${host.offsetTop}|${axisW}|${items.map((i) => `${i.title}${Math.round(i.y)}`).join(',')}|${dark}|${point ? `${Math.round(point.x)},${Math.round(point.y)}` : ''}`;
      if (key === lastKey) return;
      lastKey = key;
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${cv.width / dpr}px`;
      cv.style.height = `${cv.height / dpr}px`;
      cv.style.top = `${host.offsetTop}px`;
      cv.style.left = `${host.offsetLeft}px`;
      const g = cv.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const GAP = 18;
      const pos = items.map((i) => i.y);
      for (let i = 1; i < pos.length; i++) if (pos[i]! - pos[i - 1]! < GAP) pos[i] = pos[i - 1]! + GAP;
      // if the pile ran off the bottom, pull it back up
      for (let i = pos.length - 2; i >= 0; i--) if (pos[i + 1]! - pos[i]! < GAP && pos[i + 1]! > h - 34) pos[i] = pos[i + 1]! - GAP;
      const snap = (v: number): number => Math.round(v * dpr) / dpr;
      const FONT = '600 11px "Segoe UI", system-ui, sans-serif';
      g.font = FONT;
      g.textBaseline = 'middle';
      // keep a blank column on the right for the labels, so they never cover the latest candles
      const widest = items.reduce((m, it) => Math.max(m, g.measureText(it.title).width + 14), 0);
      const sp = c.timeScale().options().barSpacing || 6;
      const want = Math.min(90, Math.ceil((widest + 26 + strikeRoom.current) / sp));
      if (Math.abs((c.timeScale().options().rightOffset ?? 0) - want) > 1) c.timeScale().applyOptions({ rightOffset: want });
      lbWidth.current = widest;
      boxes = [];
      items.forEach((it, i) => {
        const y = snap(pos[i]!);
        // one column, all the same width, so the eye reads straight down
        const tw = Math.ceil(widest);
        const x = snap(w - axisW - tw - 6);
        if (Math.abs(y - it.y) > 1.5) {
          g.strokeStyle = it.color;
          g.globalAlpha = 0.6;
          g.beginPath();
          g.moveTo(x + tw, y);
          g.lineTo(w - axisW, it.y);
          g.stroke();
          g.globalAlpha = 1;
        }
        // the plan's own lines are filled; everything else is quiet: plain ground with a coloured edge
        const own = /^(ENTRY|EXIT|TARGET) /.test(it.title);
        g.fillStyle = own ? it.color : css('--surface');
        g.fillRect(x, y - 7, tw, 14);
        g.fillStyle = it.color;
        g.fillRect(x, y - 7, 3, 14);
        g.font = own ? FONT.replace('600', '700') : FONT;
        g.fillStyle = own ? '#fff' : css('--text');
        g.fillText(it.title, x + 8, y + 0.5);
        if (it.all.length > 1) boxes.push({ x, y, w: tw, all: it.all, color: it.color });
      });
      const at = point;
      const hit = at ? boxes.find((b) => at.x >= b.x - 4 && at.x <= b.x + b.w + 4 && Math.abs(at.y - b.y) <= 10) : undefined;
      if (hit) {
        const bw = hit.all.reduce((m, t) => Math.max(m, g.measureText(t).width), 0) + 14;
        const bh = hit.all.length * 16 + 6;
        const bx = Math.max(2, hit.x + hit.w - bw);
        const by = Math.max(2, Math.min(h - bh - 2, hit.y + 9));
        g.fillStyle = css('--surface');
        g.strokeStyle = hit.color;
        g.fillRect(bx, by, bw, bh);
        g.strokeRect(bx, by, bw, bh);
        g.fillStyle = css('--text');
        hit.all.forEach((t, k) => g.fillText(t, bx + 7, by + 11 + k * 16));
      }
    };
    draw();
    const move = (e: PointerEvent): void => {
      const r = host.getBoundingClientRect();
      point = { x: e.clientX - r.left, y: e.clientY - r.top };
      draw();
    };
    const leave = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return; // a tap keeps the list open until the next tap
      point = null;
      draw();
    };
    host.addEventListener('pointermove', move, true);
    host.addEventListener('pointerdown', move, true);
    host.addEventListener('pointerleave', leave);
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') draw(); }, 300);
    return () => {
      window.clearInterval(t);
      host.removeEventListener('pointermove', move, true);
      host.removeEventListener('pointerdown', move, true);
      host.removeEventListener('pointerleave', leave);
    };
  }, [lbVer, dark]);

  // the whole day in view, with a blank strip on the right as wide as the price labels (and a little room on the left for the 9:15 marker)
  const barCount = useRef(0);
  const fitDay = (): void => {
    const ts = chart.current?.timeScale();
    const count = barCount.current;
    const w = ts?.width() ?? 0;
    if (!ts || !count || !(w > 0)) return;
    const blank = Math.min(0.5, (lbWidth.current + 26) / w);
    ts.setVisibleLogicalRange({ from: -1.5, to: -1.5 + (count + 1.5) / (1 - blank) });
  };
  // a chart is often sized before its place on the screen is settled, and the labels appear after the candles: fit again when either width changes
  useEffect(() => {
    let last = '';
    const t = window.setInterval(() => {
      const w = chart.current?.timeScale().width() ?? 0;
      if (!(w > 0) || !barCount.current) return;
      const key = `${Math.round(w / 40)}|${Math.round(lbWidth.current / 24)}`;
      if (key !== last) { last = key; fitDay(); }
    }, 400);
    return () => window.clearInterval(t);
  }, []);

  // draw the data
  useEffect(() => {
    const cs = candleS.current;
    const vs = volS.current;
    if (!cs || !vs) return;
    cs.setData(candles.map((k) => ({ time: toTime(k[0]), open: k[1], high: k[2], low: k[3], close: k[4] })));
    const hasVol = candles.some((k) => k[5] > 0); // indices carry no volume: draw no volume bars
    vs.setData(hasVol ? candles.map((k) => ({ time: toTime(k[0]), value: k[5], color: k[4] >= k[1] ? css('--up-soft') : css('--dn-soft') })) : []);
    if (candles.length) {
      const ts = chart.current?.timeScale();
      ts?.fitContent();
      barCount.current = candles.length;
      fitDay();
    }
    const l = candles[candles.length - 1];
    lastC.current = l ? { time: toTime(l[0]), open: l[1], high: l[2], low: l[3], close: l[4] } : null;
  }, [candles, dark]);

  // a live tick moves the forming candle, or starts the next one
  useEffect(() => {
    const cs = candleS.current;
    const cur = lastC.current;
    if (!tick || !cs || !cur || !(tick.ltp > 0)) return;
    const nowSec = Math.floor(Date.now() / 1000);
    const at = tick.ts && Math.abs(tick.ts - nowSec) < 120 ? tick.ts : nowSec;
    const bucket = (Math.floor((at + IST_SEC) / 300) * 300) as UTCTimestamp;
    if (bucket < cur.time) return;
    const next = bucket === cur.time ? { time: cur.time, open: cur.open, high: Math.max(cur.high, tick.ltp), low: Math.min(cur.low, tick.ltp), close: tick.ltp } : { time: bucket, open: tick.ltp, high: tick.ltp, low: tick.ltp, close: tick.ltp };
    lastC.current = next;
    cs.update(next);
  }, [tick]);

  // level lines
  useEffect(() => {
    const cs = candleS.current;
    if (!cs) return;
    lines.current.forEach((l) => cs.removePriceLine(l));
    lines.current = [];
    labels.current = [];
    // the labels are drawn by the overlay below, spread apart so they never sit on top of each other
    for (const x of extra ?? []) {
      lines.current.push(cs.createPriceLine({ price: x.price, color: x.color, lineWidth: 1, lineStyle: x.dashed ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: false, title: '' }));
      labels.current.push({ price: x.price, title: x.title, color: x.color });
    }
    // the price from which the first target is worth 1.5 times the risk
    if (plan?.t1) {
      const at = (plan.t1.price + 1.5 * plan.stop) / 2.5;
      lines.current.push(cs.createPriceLine({ price: at, color: idle ? css('--muted') : css('--accent'), lineWidth: 1, lineStyle: LineStyle.SparseDotted, axisLabelVisible: false, title: '' }));
      labels.current.push({ price: at, title: '1.5R from here', color: idle ? css('--muted') : css('--accent') });
    }
    setLbVer((n) => n + 1);
    if (!scanItem || !layers.levels) return;
    const add = (price: number | null, title: string, color: string, style: LineStyle) => {
      if (price == null || Number.isNaN(price)) return;
      lines.current.push(cs.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: false, title: '' }));
      labels.current.push({ price, title, color });
    };
    add(scanItem.ast, `AST${pctOf('pAST')}`, css('--up'), LineStyle.Solid);
    add(scanItem.aso, `ASO${pctOf('pASO')}`, css('--up'), LineStyle.Dashed);
    add(scanItem.anchor, 'Open', css('--accent'), LineStyle.Dotted);
    add(scanItem.bso, `BSO${pctOf('pBSO')}`, css('--dn'), LineStyle.Dashed);
    add(scanItem.bst, `BST${pctOf('pBST')}`, css('--dn'), LineStyle.Solid);
    setLbVer((n) => n + 1);
  }, [scanItem, dark, candles.length, extra, layers.levels, lp, layers.prob, plan?.stop, plan?.t1?.price, idle]);

  const dayCandles = candles.filter((k) => k[0].slice(0, 10) === day);
  // the market-wide no-trade guard, for NSE names only
  const guard = useMarketGuard(sym, day);
  const last = dayCandles[dayCandles.length - 1];
  // no change is shown until the previous close is known: measuring from the open instead can even show the wrong sign
  const ref = prevDay && prevDay.key === `${token}|${shownDay}` ? prevDay.close : null;
  // once the session is over the price is the exchange's closing price, not the last 5-minute trade
  const closing = !ms.open && !getSnapshot() && prevDay && prevDay.key === `${token}|${shownDay}` ? prevDay.official : null;
  const px = tick && tick.ltp > 0 && live ? tick.ltp : closing ?? last?.[4];
  const chg = px != null && ref != null ? px - ref : null;
  const pct = chg != null && ref ? (chg / ref) * 100 : null;

  // the daily-chart view sits at the end of the plan line: the header has no room for it with several charts side by side
  const stageWord = (v: string): string => {
    const m = /stage ?([1-4])/i.exec(v);
    const n = m ? Number(m[1]) : /basing/i.test(v) ? 1 : /topping/i.test(v) ? 3 : 0;
    return n ? `Stage ${n} ${['', 'basing', 'advancing', 'topping', 'declining'][n]}` : '';
  };
  const dailyChip = daily?.name === sym && daily.trend ? (
    <button type="button" className={`daily-chip ${daily.trend.dir > 0 ? 'up' : daily.trend.dir < 0 ? 'dn' : ''}`} onClick={() => setDailyOpen(!dailyOpen)} aria-expanded={dailyOpen} title={`Positional view from daily candles at the close of ${daily.asOf}: ${daily.trend.verdict}${daily.trend.timing ? ` · ${daily.trend.timing}` : ''}. Tap for its levels.`}>
      Daily: {daily.trend.verdict.replace(/\s*\(.*\)\s*/, '')}{daily.trend.conviction != null ? ` ${daily.trend.conviction}%` : ''}{stageWord(daily.trend.verdict) ? ` · ${stageWord(daily.trend.verdict)}` : ''}
    </button>
  ) : null;

  return (
    <div className={`page chart-page${embedded ? ' embedded' : ''}${active ? ' active' : ''}`} onPointerDown={onActive}>
      <div className="pane-card">
      <header className="page-head">
        <div title={`5-minute candles · ${day}${live ? (stream.state === 'live' ? ' · live' : ' · connecting') : ''}${nextIn ? ' · ' + nextIn : ''}`}>
          <InstrumentPicker value={sym} options={options.length ? options : DEFAULT_NAMES} quick={DEFAULT_NAMES} onChange={(n) => (onName ? onName(n) : go(`chart/${encodeURIComponent(n)}/${day}`))} />
          <p className="sub">
            5-minute candles · {day}
            {live ? (stream.state === 'live' ? ' · live' : ' · connecting to live prices') : ''}{nextIn ? ' · ' + nextIn : ''}
          </p>
        </div>
        <div className="cv-chips">
          {/* the one verdict: the classic Focus gate headline comes first, then the other reads. */}
          <a className={`call gate ${gateTone}`} href="#/focus" title={line ? `${line.text} · ${gates?.greens} of ${gates?.judged} gates green${gates?.live ? '' : ' · not live'}` : 'Reading the Focus gates'} onClick={() => { try { localStorage.setItem('groot.focus', sym); } catch { /* ignore */ } }}>
            {line ? line.text : 'Reading the gates…'}
          </a>
          {cons && (() => { const st = stance(cons as never); return st ? <span className={`call ${st.tone}`} title={`${st.hint} (the app's call: ${cons.outcome})`}>{st.label}</span> : <span className={`call ${cons.outcome.includes('LONG') ? 'up' : cons.outcome.includes('SHORT') ? 'dn' : 'flat'}`}>{leanWord(cons.outcome)}</span>; })()}
          <SideStrength cons={cons} compact />
          {cons && <span className={`num score-chip ${tone(cons.score.score.total)}`}>score {signed(cons.score.score.total, 2)}</span>}
          {cons?.deadZoneBand && !cons.deadZoneBand.broken && !/dead zone/i.test(cons.outcome) && <span className="chip-dz">dead zone</span>}
          {!plan && <span className="chip-noplan" title="A plan needs the option chain and a clear direction. It appears here and on the chart when ready.">no plan yet</span>}
          {onDetails && answer && <button type="button" className={`entry-chip ${answer.tone}`} onClick={onDetails} title={`${answer.title}. ${answer.text}`}>{shortAnswer(answer)}</button>}
        </div>
        <div className="cv-reads">
          <PosChip name={sym} />
          <HeadReads name={sym} />
        </div>
        <div className="why-wrap">
          <IconButton icon="info" label="What is happening on this chart, in plain words" on={whyOpen} onClick={() => setWhyOpen((v) => !v)} />
          {whyOpen && createPortal(
            <div className="why-back" onClick={() => setWhyOpen(false)}>
            <div className="why-pop" role="dialog" aria-label="What is happening" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="why-x" onClick={() => setWhyOpen(false)} aria-label="Close">×</button>
              <h3 className="why-title">{sym}: what is happening</h3>
              {explain({ label: sym, stance: cons ? stance(cons as never) : null, families: ((cons as { families?: { name: string; dir: number }[] } | null)?.families) ?? [], score: cons?.score.score.total ?? null, price: px ?? null, plan: plan ? { long: plan.long, entryPx: plan.entryPx, stop: plan.stop, t1: plan.t1?.price ?? null, t2: plan.t2?.price ?? null } : null, answer, deadZone: !!cons?.deadZoneBand && !cons.deadZoneBand.broken }).map((p) => (
                <section key={p.h}><h4>{p.h}</h4>{p.lines.map((l, k) => <p key={k}>{l}</p>)}</section>
              ))}
              <small className="muted">A reading of the app's rules. Not advice; nothing is ever traded for you.</small>
            </div>
            </div>,
            document.body,
          )}
        </div>
        <IconButton icon="eye" label="Insights: option ticket, futures, OI movie, days like today, what changed" onClick={() => setInsight('ticket')} />
        <div className="quote-block">
          <div className="idx-price num">{px != null ? nf(px) : '—'}</div>
          <div className={`idx-chg num ${tone(chg)}`}>
            {chg != null ? `${signed(chg)}  (${signed(pct)}%)` : ''}
          </div>
        </div>
      </header>

      {err && (
        <p className="banner err" role="alert">
          {err} <button className="btn" onClick={() => { setLoading(true); void loadCandles(); }}>Try again</button>
        </p>
      )}

      {(plan || embedded || dailyChip) && (
      <div className={`plan-line ${plan ? (plan.long ? 'up' : 'dn') : dailyChip ? 'none' : 'none level'}${plan && cons && /^WAIT/.test(cons.outcome) ? ' idle' : ''}`}>
        {plan ? (
          <>
            <b>{plan.long ? 'LONG' : 'SHORT'} plan{cons && /^WAIT/.test(cons.outcome) ? ' (not active: the call is WAIT)' : ''}</b>
            {px != null && (() => {
              const over = planOver({ long: plan.long, price: px, stop: plan.stop, t1: plan.t1?.price ?? null });
              const dir = plan.long ? 1 : -1;
              const away = (px - plan.entryPx) * dir;
              const zone = Math.abs(plan.entryPx - plan.stop) * ZONE_SHARE;
              // the status strip below says where price is; only a finished plan is still named here
              if (!over && planState.view) return null;
              const text = over || (away > zone ? `waiting: price must come ${plan.long ? 'down' : 'up'} to ${nfi(plan.entryPx)} (${nfi(away)} away)` : 'price is in the entry zone');
              return <span className={over ? 'dn' : 'muted'} title="Where price is against this plan now. The plan is finished only at its stop or target 1.">{text}</span>;
            })()}
            <span>Entry <b className="num">{nfi(plan.entryPx)}</b></span>
            <span>Exit (stop) <b className="num">{nfi(plan.stop)}</b></span>
            {plan.t1 && <span>Target 1 <b className="num">{nfi(plan.t1.price)}</b></span>}
            {plan.t2 && <span>Target 2 <b className="num">{nfi(plan.t2.price)}</b></span>}
            {plan.t1 && plan.entryPx !== plan.stop && <span className="muted">R:R {(Math.abs(plan.t1.price - plan.entryPx) / Math.abs(plan.entryPx - plan.stop)).toFixed(1)}</span>}
          </>
        ) : (
          embedded && <span>No trade plan yet</span>
        )}
        {dailyChip}
      </div>
      )}

      <PlanStatus view={planState.view} />

      {embedded && !(plan && px != null) && <div className="ec ec-none">No plan to check</div>}

      {plan && px != null && (
        <EntryCheck
          gate={line && (line.act === 'LONG' || line.act === 'SHORT') ? null : (line?.text ?? 'the gates are not read yet')}
          key={sym}
          name={sym}
          day={day}
          input={{
            long: plan.long, entry: plan.entryPx, stop: plan.stop, t1: plan.t1?.price ?? null, price: px,
            call: cons?.outcome ?? '',
            // while live the newest candle is still forming, so the one before it is judged
            candle: (() => { const k = dayCandles[dayCandles.length - (live ? 2 : 1)]; return k ? { open: k[1], high: k[2], low: k[3], close: k[4] } : null; })(),
            deadZone: !!cons?.deadZoneBand && !cons.deadZoneBand.broken,
            guard,
            tooFar: plan.tooFar,
          }}
        />
      )}

      {dailyOpen && daily?.name === sym && daily.trend && (
        <div className="fut-bar num">
          <span><small>Positional, close of</small><b>{daily.asOf}</b></span>
          <span><small>Entry</small><b>{daily.trend.entry != null ? nf(daily.trend.entry) : '—'}</b></span>
          <span><small>Stop</small><b>{daily.trend.stop != null ? nf(daily.trend.stop) : '—'}</b></span>
          <span><small>Target</small><b>{daily.trend.target != null ? nf(daily.trend.target) : '—'}</b></span>
          {plan && daily.trend.dir !== 0 && (
            <span className={(daily.trend.dir > 0) === plan.long ? 'up' : 'daily-against'}><b>The {plan.long ? 'long' : 'short'} plan today goes {(daily.trend.dir > 0) === plan.long ? 'with' : 'against'} it</b></span>
          )}
          <span><small>A swing view over days, not an intraday signal</small></span>
        </div>
      )}

      {futNow && futNow.name === sym && <FutBar f={futNow} spot={px ?? null} commodity={isCmd} />}
      </div>

      {!layersIn && (
      <div className="layer-chips" role="group" aria-label="Show on the chart">
        {LAYER_GROUPS.map((g) => (
          <span key={g.title} className="layer-group" role="group" aria-label={g.title}>
            <small>{g.title}</small>
            {g.keys.map((k) => (
              <button key={k} className={layers[k] ? 'on' : ''} aria-pressed={layers[k]} onClick={() => toggleLayer(k)}>
                {LAYER_DEFS.find((d) => d[0] === k)![1]}
              </button>
            ))}
          </span>
        ))}
      </div>
      )}

      <section className="card chart-card">
        <div className="legend num" aria-live="off">
          {(legend ?? (last ? { o: last[1], h: last[2], l: last[3], c: last[4], v: last[5], t: last[0].slice(11, 16) } : null)) &&
            (() => {
              const l = legend ?? { o: last![1], h: last![2], l: last![3], c: last![4], v: last![5], t: last![0].slice(11, 16) };
              return (
                <>
                  <span>{l.t}</span>
                  <span>
                    O <b>{nf(l.o)}</b>
                  </span>
                  <span>
                    H <b>{nf(l.h)}</b>
                  </span>
                  <span>
                    L <b>{nf(l.l)}</b>
                  </span>
                  <span>
                    C <b>{nf(l.c)}</b>
                  </span>
                  <span>
                    Vol <b>{nfi(l.v)}</b>
                  </span>
                </>
              );
            })()}
        </div>
        {layers.events && (note.length > 0 ? (
          <button type="button" className="move-note" onClick={() => setNote([])} title="Close">
            {note.map((m, i) => <MarkerNote key={i} m={m} />)}
          </button>
        ) : hover ? (
          <div className={`move-note hover${hover.right ? ' right' : ''}`} role="tooltip">
            {hover.list.map((m, i) => <MarkerNote key={i} m={m} />)}
          </div>
        ) : null)}
        <div ref={el} className="chart-host" />
        {embedded && !showOi && layers.flow && oi && oi.rows.length > 0 && (
          <div className={`oi-inset${insetShut ? ' shut' : ''}`}>
            <button type="button" className="oi-inset-h" aria-expanded={!insetShut} onClick={() => setInsetShut((v) => !v)}>{insetShut ? '▸' : '▾'} OI change / OBV by strike</button>
            {!insetShut && <OiObvBars rows={oi.rows} walls={oi.walls} half={138} name={sym} spot={oi.ltp} />}
          </div>
        )}
        <canvas ref={rrEl} className="rr-cv" aria-hidden="true" />
        <canvas ref={lbEl} className="rr-cv lb-cv" aria-hidden="true" />
        {/* the two strips sit under the chart, each saying in words what it reads now (or at the candle under the pointer) */}
        {(() => {
          const at = legend?.t ?? null;
          const sr = readingAt(sc, at, (x, y) => scoreWord(x.total) === scoreWord(y.total));
          const fr = readingAt(fut, at, (x, y) => x.remark === y.remark);
          const side = (n: number): string => (n > 0 ? 'up' : n < 0 ? 'dn' : 'flat');
          return (
            <>
              <div className="strip" hidden={!(layers.score && sc.length)}>
                <div className="strip-head num">
                  <b>Score</b>
                  {sr && <><span className={`call ${side(sr.point.total > 0.5 ? 1 : sr.point.total < -0.5 ? -1 : 0)}`}>{signed(sr.point.total, 1)} · {scoreWord(sr.point.total)}</span><em>{at ? `at ${at}` : 'now'}, since {sr.since}</em></>}
                  <small>all signals added up: bar up = bullish, down = bearish</small>
                </div>
                <canvas ref={scEl} className="score-strip-cv" aria-hidden="true" />
              </div>
              <div className="strip" hidden={!(layers.fut && fut.length)}>
                <div className="strip-head num">
                  <b>Futures</b>
                  {fr && <><span className={`call ${side(fr.point.dir)}`}>{futWords(fr.point.remark)}</span><em>{at ? `at ${at}` : 'now'}, since {fr.since}</em></>}
                  <small>price with open interest: green bullish, red bearish, grey unclear</small>
                </div>
                <canvas ref={futEl} className="fut-strip-cv" aria-hidden="true" />
              </div>
            </>
          );
        })()}
        {loading && (
          <div className="chart-skel" role="status" aria-label="Loading candles">
            <div aria-hidden="true">{[42, 55, 48, 66, 58, 72, 60, 50, 63, 78, 70, 82, 74, 60, 68, 54, 62, 76, 69, 84, 72, 58, 65, 51].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
            <span>Loading {sym} candles…</span>
          </div>
        )}
        {!loading && candles.length === 0 && !err && <div className="chart-loading">No candles for this day.</div>}
      </section>
      {layers.futpanel && !(embedded && showOi) && (
        <section className="card ff-card" aria-label="Futures price, open interest and premium">
          <div className="card-head"><button type="button" className="fold-btn" onClick={foldFf} aria-expanded={!ffShut} aria-label={ffShut ? 'Show the futures panel' : 'Fold the futures panel'} title={ffShut ? 'Show the futures panel' : 'Fold the futures panel'}>{ffShut ? '▸' : '▾'}</button><h2>Futures panel</h2><span className="muted">{sym}</span></div>
          {!ffShut && (embedded ? <FutRead key={sym} name={sym} /> : <FutFlow key={sym} name={sym} />)}
        </section>
      )}

      {(!embedded || showOi) && (
        <section className={`card cv-oibars${oiShut ? ' shut' : ''}`} aria-label="Open interest and futures panel">
          <div className="card-head"><button type="button" className="fold-btn" onClick={foldOi} aria-expanded={!oiShut} title={oiShut ? 'Show the strike panel' : 'Fold the strike panel'} aria-label={oiShut ? 'Show the strike panel' : 'Fold the strike panel'}>{oiShut ? '▸' : '▾'}</button><h2>{embedded && oiView === 'fut' ? 'Futures' : 'OI / OBV by strike'}</h2><Info k="OI / OBV by strike" /><div className="seg oi-view" role="group" aria-label="Strike panel view"><button type="button" className={oiView === 'bars' ? 'on' : ''} aria-pressed={oiView === 'bars'} onClick={() => pickOiView('bars')}>Bars</button><button type="button" className={oiView === 'movie' ? 'on' : ''} aria-pressed={oiView === 'movie'} onClick={() => pickOiView('movie')}>OI movie</button>{embedded && <button type="button" className={oiView === 'fut' ? 'on' : ''} aria-pressed={oiView === 'fut'} onClick={() => pickOiView('fut')}>Futures</button>}</div><span className="muted">{oi ? `${sym} · ${oi.expiry}` : ''}</span><Stamp at={oiStamp?.at} changedAt={oiStamp?.changedAt} /></div>
          {oiShut ? null : embedded && oiView === 'fut' ? <FutFlow key={sym} name={sym} compact /> : oiView === 'movie' ? <OiMoviePanel key={sym} name={sym} compact /> : oi ? <OiObvBars rows={oi.rows} walls={oi.walls} half={embedded ? 74 : 120} /> : oiErr ? <p className="warn-note small-note" role="status">The option chain of {sym} could not be read: {oiErr} <button className="btn" onClick={() => setAgain((n) => n + 1)}>Try again</button></p> : <p className="muted state-note is-loading">Reading the option chain…</p>}
        </section>
      )}

      {insight && <InsightModal name={sym} start={insight} onClose={() => setInsight(null)} />}

      {scanItem && !embedded && (
        <section className="card levels-card">
          <div className="card-head">
            <h2>
              9:15 levels <span className={`zone-badge z-${scanItem.zone.replace('/', '')}`}>{scanItem.zone}</span>
            </h2>
            <span className="cv-links">
              <a className="pill" href="#/focus" onClick={() => { try { localStorage.setItem('groot.focus', sym); } catch { /* ignore */ } }}>Trade Focus →</a>
            </span>
          </div>
          <ul className="lvl-list num">
            {([['AST', scanItem.ast, 'up'], ['ASO', scanItem.aso, 'up'], ['Open', scanItem.anchor, 'acc'], ['BSO', scanItem.bso, 'dn'], ['BST', scanItem.bst, 'dn']] as [string, number | null, string][])
              .filter((r): r is [string, number, string] => r[1] != null)
              .map(([l, v, t]) => {
                const d = px != null ? v - px : null;
                return (
                  <li key={l} className={t}>
                    <b>{l}</b>
                    <span>{nf(v)}</span>
                    <em className="muted">{d == null ? '' : Math.abs(d) < 0.005 * (px ?? 1) / 10 ? 'at price' : `${d > 0 ? '+' : '−'}${nf(Math.abs(d))} · ${d > 0 ? 'above' : 'below'}`}</em>
                  </li>
                );
              })}
          </ul>
        </section>
      )}
    </div>
  );
}
