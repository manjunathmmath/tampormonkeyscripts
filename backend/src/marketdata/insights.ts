import { MCX_MULT } from '../engine/focus.js';
import { dayMarkers, daysLike, estimateTicket, oiMovie, type DaysLike, type Marker, type OiMovie, type OiMovieRow, type TicketEstimate } from '../engine/insights.js';
import { expiryEndMs } from '../engine/optionChain.js';
import type { StrategyKey } from '../engine/optionStrategy.js';
import { riskBudget } from '../settings/budget.js';
import type { InstrumentBook } from '../instruments/book.js';
import type { Candle } from '../kite/client.js';
import type { ChainRequest, ChainResult } from './optionChain.js';
import { nearestFuture } from './futures.js';
import { dropFormingCandle, trimCandles } from './history.js';
import type { StrikeResult } from './strikes.js';

type Req = { name: string; day: string; asOf?: string };

export interface InsightDeps {
  book: () => InstrumentBook | undefined;
  tokens: () => Record<string, number>;
  isMcx: (name: string) => boolean;
  history: { candles(q: { token: number; interval: '5minute'; from: string; to: string; oi?: boolean; asOf?: string }): Promise<Candle[]> };
  chains: { load(r: ChainRequest): Promise<ChainResult> };
  strikes: { load(r: Req, strategy?: StrategyKey): Promise<StrikeResult> };
  score: { load(r: Req): Promise<{ trend?: { levels?: unknown; ltp: number } | null }> };
  plan: (r: Req) => Promise<unknown>;
  consensus: { load(r: Req): Promise<{ outcome: string; agree: number; voting: number }> };
  headlines?: () => Promise<{ items: { title: string; ts: number; tag: { level: string; watch: string[] } }[] }>;
  settings: { num(k: string): number | null };
  now?: () => number;
}

export interface PlanLevels { long: boolean; entry: number; stop: number; t1: number | null; t2: number | null }

export interface TicketOption {
  strategy: StrategyKey;
  label: string;
  expiry: string;
  dte: number;
  legs: { type: 'CE' | 'PE'; side: 'BUY' | 'SELL'; strike: number; premium: number | null }[];
  estimate: TicketEstimate | null;
  /** worst loss per lot at expiry, in rupees, if entered at the plan entry */
  maxLoss: number | 'unlimited' | null;
  /** lots whose estimated loss at the stop fits the risk budget */
  lotsAtStop: number | null;
  /** lots whose worst loss at expiry fits it (a gap past the stop) */
  lotsAtWorst: number | null;
  note: string | null;
}

export interface Ticket {
  name: string;
  plan: PlanLevels;
  spot: number | null;
  multiplier: number;
  budget: number | null;
  options: TicketOption[];
  problems: string[];
}

export type RadarState = 'AT' | 'NEAR' | 'WAITING' | 'NO PLAN';
export interface RadarRow {
  name: string;
  mcx: boolean;
  state: RadarState;
  spot: number | null;
  long: boolean | null;
  entry: number | null;
  stop: number | null;
  t1: number | null;
  distance: number | null;
  distancePct: number | null;
  rr: number | null;
  agree: string | null;
  why: string | null;
}

export interface MarkerView { name: string; day: string; markers: Marker[]; missing: string[] }

const YEAR = 365 * 24 * 3600 * 1000;
const istDay = (ms: number): string => new Date(ms + 19800000).toISOString().slice(0, 10);
const istTime = (ms: number): string => new Date(ms + 19800000).toISOString().slice(11, 16);
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** The chart insights: option ticket, open-interest movie, setup radar, days like today and move markers. Reads only. */
export class InsightService {
  private readonly now: () => number;
  private radarCache = new Map<string, { at: number; rows: RadarRow[] }>();
  constructor(private readonly d: InsightDeps) {
    this.now = d.now ?? Date.now;
  }

  async ticket(req: Req, plan: PlanLevels): Promise<Ticket> {
    const mcx = this.d.isMcx(req.name);
    const keys: StrategyKey[] = plan.long ? ['long_call', 'bull_call', 'bull_put'] : ['long_put', 'bear_put', 'bear_call'];
    const budget = riskBudget(this.d.settings) || null;
    const problems: string[] = [];
    const options: TicketOption[] = [];
    let spot: number | null = null;
    let multiplier = 0;
    // the moment the premiums belong to: the snapshot time, else now on today, else that day's close
    const at = req.asOf ? Date.parse(`${req.day}T${req.asOf}:00+05:30`) : req.day === istDay(this.now()) ? this.now() : Date.parse(`${req.day}T${mcx ? '23:30' : '15:30'}:00+05:30`);
    for (const key of keys) {
      let r: StrikeResult;
      try {
        r = await this.d.strikes.load(req, key);
      } catch (e) {
        problems.push((e as Error).message);
        break;
      }
      spot = r.spot;
      multiplier = r.lotSize;
      const years = Math.max((expiryEndMs(`${r.expiry.slice(8, 10)}-${r.expiry.slice(5, 7)}-${r.expiry.slice(0, 4)}`) - at) / YEAR, 1 / (365 * 24));
      const estimate = multiplier ? estimateTicket(r.legs, { spot: r.spot, years, multiplier, entry: plan.entry, stop: plan.stop, t1: plan.t1, t2: plan.t2 }) : null;
      // the strike service prices the worst case at today's premiums; every other figure assumes getting in at the plan entry, so move it to the same basis
      const netNow = r.legs.reduce((a, l) => a + (l.side === 'BUY' ? 1 : -1) * (l.premium ?? 0), 0);
      const worst = r.perLot?.maxLoss ?? null;
      const maxLoss = typeof worst !== 'number' ? worst : estimate ? Math.max(0, Math.round(worst + (estimate.netAtEntry - netNow) * multiplier)) : null;
      const atStop = estimate ? -estimate.stop.pnl : 0;
      options.push({
        strategy: key, label: r.label, expiry: r.expiry, dte: r.dte,
        legs: r.legs.map((l) => ({ type: l.type, side: l.side, strike: l.strike, premium: l.premium })),
        estimate, maxLoss,
        lotsAtStop: budget && atStop > 0 ? Math.floor(budget / atStop) : null,
        lotsAtWorst: budget && typeof maxLoss === 'number' && maxLoss > 0 ? Math.floor(budget / maxLoss) : null,
        note: !multiplier ? `The lot size of ${req.name} is not known, so there are no rupee figures.` : !estimate ? 'A leg has no usable price yet, so this one cannot be estimated.' : null,
      });
    }
    if (mcx && !MCX_MULT[req.name]) problems.push(`No contract multiplier is stored for ${req.name}.`);
    return { name: req.name, plan, spot, multiplier, budget, options, problems };
  }

  /** what is needed to size a trade on a name: the budget, the futures lot and whether the shares themselves can be traded */
  size(req: Req): { name: string; kind: 'index' | 'stock' | 'commodity'; budget: number | null; capital: number | null; futures: { symbol: string; expiry: string; multiplier: number } | null } {
    const book = this.d.book();
    const mcx = this.d.isMcx(req.name);
    const f = book ? nearestFuture(book, req.name, req.day) : undefined;
    // Kite lists MCX contracts with lot size 1: a commodity uses the rupee value of a 1.00 move per lot
    const multiplier = mcx ? (MCX_MULT[req.name] ?? 0) : (f?.lotSize ?? 0);
    const index = /^(NIFTY( 50| BANK| FIN SERVICE| MID SELECT)?|SENSEX|BANKEX|INDIA VIX)$/.test(req.name);
    return {
      name: req.name,
      kind: mcx ? 'commodity' : index ? 'index' : 'stock',
      budget: riskBudget(this.d.settings) || null,
      capital: this.d.settings.num('margin') || null,
      futures: f && multiplier ? { symbol: f.symbol, expiry: f.expiry, multiplier } : null,
    };
  }

  async movie(req: Req): Promise<OiMovie & { name: string; day: string; expiry: string }> {
    const res = await this.d.chains.load({ ...req, strikesToShow: 7 });
    return { ...oiMovie(res.chain.tableData as unknown as OiMovieRow[], res.chain.spotCandles, this.d.isMcx(req.name)), name: res.name, day: res.day, expiry: res.expiry };
  }

  private async radarRow(name: string, day: string, asOf?: string): Promise<RadarRow> {
    const mcx = this.d.isMcx(name);
    const empty: RadarRow = { name, mcx, state: 'NO PLAN', spot: null, long: null, entry: null, stop: null, t1: null, distance: null, distancePct: null, rr: null, agree: null, why: null };
    try {
      const req = { name, day, asOf };
      const o = (await this.d.plan(req)) as { ok: boolean; why?: string; spot?: number; plan?: { long: boolean; entryPx: number; stop: number; t1: { price: number } | null } | null };
      const c = await this.d.consensus.load(req).catch(() => null);
      const agree = c ? `${c.agree}/${c.voting}` : null;
      const p = o.ok ? o.plan : null;
      if (!p || !o.spot) return { ...empty, spot: o.spot ?? null, agree, why: o.why ?? 'No clear direction yet.' };
      const distance = o.spot - p.entryPx;
      const distancePct = (Math.abs(distance) / o.spot) * 100;
      const risk = Math.abs(p.entryPx - p.stop);
      return {
        ...empty, spot: o.spot, long: p.long, entry: p.entryPx, stop: p.stop, t1: p.t1?.price ?? null, distance, distancePct,
        rr: p.t1 && risk ? Math.abs(p.t1.price - p.entryPx) / risk : null,
        // the same 0.15% as the entry alert
        state: distancePct <= 0.15 ? 'AT' : distancePct <= 0.5 ? 'NEAR' : 'WAITING', agree,
      };
    } catch (e) {
      return { ...empty, why: (e as Error).message };
    }
  }

  /** every name sorted by how close price is to its plan's entry; kept for 20 seconds */
  async radar(names: string[], dayOf: (name: string) => string, asOf?: string): Promise<RadarRow[]> {
    const key = `${names.map((n) => `${n}@${dayOf(n)}`).join(',')}|${asOf ?? ''}`;
    const hit = this.radarCache.get(key);
    if (hit && this.now() - hit.at < 20000) return hit.rows;
    const rows: RadarRow[] = [];
    for (let i = 0; i < names.length; i += 3) rows.push(...(await Promise.all(names.slice(i, i + 3).map((n) => this.radarRow(n, dayOf(n), asOf)))));
    rows.sort((a, b) => (a.distancePct ?? Infinity) - (b.distancePct ?? Infinity) || a.name.localeCompare(b.name));
    if (this.radarCache.size > 20) this.radarCache.clear();
    this.radarCache.set(key, { at: this.now(), rows });
    return rows;
  }

  private tokenFor(name: string, day: string): number | undefined {
    const book = this.d.book();
    return this.d.tokens()[name] ?? (book ? nearestFuture(book, name, day)?.token : undefined);
  }

  private async todayCandles(token: number, req: Req, oi = false): Promise<Candle[]> {
    const raw = await this.d.history.candles({ token, interval: '5minute', from: req.day, to: req.day, asOf: req.asOf, oi });
    const c = trimCandles(raw, req.day, req.asOf ?? null);
    return !req.asOf && req.day === istDay(this.now()) ? dropFormingCandle(c, '5minute', this.now()) : c;
  }

  async similar(req: Req): Promise<(DaysLike & { name: string; day: string; from: string }) | { name: string; day: string; why: string }> {
    const token = this.tokenFor(req.name, req.day);
    if (!token) return { name: req.name, day: req.day, why: `No price history is available for ${req.name}.` };
    const today = await this.todayCandles(token, req);
    if (today.length < 3) return { name: req.name, day: req.day, why: 'Needs at least three finished 5-minute candles today.' };
    const from = addDays(req.day, -365);
    // ends yesterday, so the server reads the year from Kite once a day and keeps it on disk
    const past = await this.d.history.candles({ token, interval: '5minute', from, to: addDays(req.day, -1) });
    const r = daysLike([...past, ...today], req.day, String(today[today.length - 1]![0]).slice(11, 16));
    return r ? { ...r, name: req.name, day: req.day, from: past.length ? String(past[0]![0]).slice(0, 10) : from } : { name: req.name, day: req.day, why: 'There is no earlier day to compare with.' };
  }

  async markers(req: Req): Promise<MarkerView> {
    const missing: string[] = [];
    const book = this.d.book();
    const token = this.tokenFor(req.name, req.day);
    if (!token) return { name: req.name, day: req.day, markers: [], missing: ['price candles'] };
    const candles = await this.todayCandles(token, req);
    const movie = await this.movie(req).catch(() => { missing.push('open-interest walls'); return null; });
    const lv = (await this.d.score.load(req).catch(() => null))?.trend?.levels as { aso?: number; bso?: number } | undefined;
    const fut = book ? nearestFuture(book, req.name, req.day) : undefined;
    const futures = fut ? await this.todayCandles(fut.token, req, true).catch(() => { missing.push('futures open interest'); return [] as Candle[]; }) : [];
    const heads = this.d.headlines ? await this.d.headlines().catch(() => null) : null;
    const watch = req.name === 'SENSEX' ? 'NIFTY 50' : req.name.replace(/^(CRUDEOIL|GOLD|SILVER)$/, '$1M');
    const news = (heads?.items ?? [])
      .filter((h) => h.tag.level === 'HIGH' && h.tag.watch.includes(watch) && istDay(h.ts) === req.day && (!req.asOf || istTime(h.ts) <= req.asOf))
      .slice(0, 8)
      .map((h) => ({ t: istTime(h.ts), title: h.title }));
    return { name: req.name, day: req.day, markers: dayMarkers({ candles, levels: { aso: lv?.aso ?? null, bso: lv?.bso ?? null }, movie, futures, news }), missing };
  }
}
