/**
 * Futures flow: price, open interest and premium of one name through the day, and a scanner that sorts every F&O stock by what price and open interest
 * did against the previous close. Descriptive only: open interest does not say who traded or why.
 */
import type { InstrumentBook, Instrument } from '../instruments/book.js';
import type { Candle } from '../kite/client.js';
import { nearestFuture } from './futures.js';
import { dropFormingCandle, trimCandles } from './history.js';

export type Group = 'LONG_BUILD' | 'SHORT_BUILD' | 'SHORT_COVER' | 'LONG_UNWIND' | 'QUIET';
/** moves smaller than these (percent) say nothing */
export const MIN_PRICE = 0.2;
export const MIN_OI = 1;

export function buildupGroup(pricePct: number, oiPct: number): Group {
  if (Math.abs(pricePct) < MIN_PRICE || Math.abs(oiPct) < MIN_OI) return 'QUIET';
  if (oiPct > 0) return pricePct > 0 ? 'LONG_BUILD' : 'SHORT_BUILD';
  return pricePct > 0 ? 'SHORT_COVER' : 'LONG_UNWIND';
}

export interface FlowPoint { t: string; price: number; oi: number | null; premium: number | null }
export interface Flow { name: string; day: string; symbol: string; expiry: string; unit: 'lots'; prevOi: number | null; points: FlowPoint[] }

/** the futures candles lined up with the spot closes of the same minute (no premium when there is no spot series: a commodity) */
export function flowPoints(fut: Candle[], spot: Candle[], lot: number): FlowPoint[] {
  const at = new Map(spot.map((c) => [String(c[0]).slice(11, 16), c[4]]));
  return fut.map((c) => {
    const t = String(c[0]).slice(11, 16);
    const s = at.get(t);
    return { t, price: c[4], oi: c[6] != null ? Math.round(c[6] / (lot > 1 ? lot : 1)) : null, premium: s != null ? Math.round((c[4] - s) * 100) / 100 : null };
  });
}

export interface BuildRow { name: string; group: Group; price: number; changePct: number; oiPct: number; premiumPct: number | null; volumeLots: number }
export interface BuildState { ready: boolean; running: boolean; done: number; total: number; at: number | null; prevDay: string | null; rows: BuildRow[]; error: string | null }

interface Quote { last_price: number; volume?: number; oi?: number; ohlc: { close: number } }

export interface FutFlowDeps {
  book: () => InstrumentBook | undefined;
  tokens: () => Record<string, number>;
  stocks: () => string[];
  isMcx: (name: string) => boolean;
  history: { candles(q: { token: number; interval: '5minute' | 'day'; from: string; to: string; oi?: boolean; asOf?: string }): Promise<Candle[]> };
  quote: (keys: string[]) => Promise<Record<string, unknown>>;
  previousDay: (day: string) => string;
  /** the trading day shown */
  day: () => string;
  background: <T>(fn: () => Promise<T>) => Promise<T>;
  now?: () => number;
}

export class FutFlowService {
  private readonly now: () => number;
  /** previous-day open interest per futures token: it never changes during the day */
  private prevOi = new Map<string, number>();
  private state: BuildState = { ready: false, running: false, done: 0, total: 0, at: null, prevDay: null, rows: [], error: null };
  constructor(private readonly d: FutFlowDeps) {
    this.now = d.now ?? Date.now;
  }

  async flow(req: { name: string; day: string; asOf?: string }): Promise<Flow> {
    const book = this.d.book();
    if (!book) throw new Error('Instruments are not loaded yet');
    const f = nearestFuture(book, req.name, req.day);
    if (!f) throw new Error(`No futures contract for ${req.name}`);
    const mcx = this.d.isMcx(req.name);
    const live = !req.asOf && req.day === new Date(this.now() + 19800000).toISOString().slice(0, 10);
    const read = async (token: number, oi: boolean): Promise<Candle[]> => {
      const c = trimCandles(await this.d.history.candles({ token, interval: '5minute', from: req.day, to: req.day, oi, asOf: req.asOf }), req.day, req.asOf ?? null);
      return live ? dropFormingCandle(c, '5minute', this.now()) : c;
    };
    const spotToken = mcx ? undefined : this.d.tokens()[req.name];
    const pd = this.d.previousDay(req.day);
    const [fut, spot, prev] = await Promise.all([
      read(f.token, true),
      spotToken ? read(spotToken, false).catch(() => [] as Candle[]) : Promise.resolve([] as Candle[]),
      this.d.history.candles({ token: f.token, interval: 'day', from: pd, to: pd, oi: true }).catch(() => [] as Candle[]),
    ]);
    const lot = f.lotSize;
    const p = prev[prev.length - 1]?.[6];
    return { name: req.name, day: req.day, symbol: f.symbol, expiry: f.expiry, unit: 'lots', prevOi: p != null ? Math.round(p / (lot > 1 ? lot : 1)) : null, points: flowPoints(fut, spot, lot) };
  }

  /** the near and next contract: open interest is added over both, so positions rolled to next month do not look like covering or unwinding */
  private contracts(name: string, day: string): Instrument[] {
    return (this.d.book()?.futures('NFO', name) ?? []).filter((f) => f.expiry >= day).slice(0, 2);
  }

  private async scan(day: string): Promise<void> {
    const pd = this.d.previousDay(day);
    const names = this.d.stocks().filter((n) => this.contracts(n, day).length);
    this.state = { ...this.state, running: true, done: 0, total: names.length, error: null, prevDay: pd, ...(this.state.prevDay !== pd ? { rows: [], ready: false } : {}) };
    // the previous day's open interest, read once per contract per day
    let i = 0;
    const work = async (): Promise<void> => {
      while (i < names.length) {
        const name = names[i++]!;
        for (const f of this.contracts(name, day)) {
          const key = `${pd}|${f.token}`;
          if (this.prevOi.has(key)) continue;
          const c = await this.d.history.candles({ token: f.token, interval: 'day', from: pd, to: pd, oi: true }).catch(() => [] as Candle[]);
          const oi = c[c.length - 1]?.[6];
          if (oi != null) this.prevOi.set(key, oi);
        }
        this.state.done++;
      }
    };
    await Promise.all(Array.from({ length: 3 }, work));
    const keys = names.flatMap((n) => [`NSE:${n}`, ...this.contracts(n, day).map((f) => `NFO:${f.symbol}`)]);
    const quotes: Record<string, Quote> = {};
    for (let k = 0; k < keys.length; k += 400) Object.assign(quotes, await this.d.quote(keys.slice(k, k + 400)));
    const rows: BuildRow[] = names.flatMap((name) => {
      const list = this.contracts(name, day);
      const near = quotes[`NFO:${list[0]!.symbol}`];
      if (!near?.last_price || !near.ohlc.close) return [];
      let now = 0;
      let before = 0;
      for (const f of list) {
        const q = quotes[`NFO:${f.symbol}`];
        const old = this.prevOi.get(`${pd}|${f.token}`);
        // a contract is counted only when both sides are known, or the change would be invented
        if (q?.oi != null && old != null) { now += q.oi; before += old; }
      }
      if (!before) return [];
      const changePct = ((near.last_price - near.ohlc.close) / near.ohlc.close) * 100;
      const oiPct = ((now - before) / before) * 100;
      const spot = quotes[`NSE:${name}`]?.last_price;
      const lot = list[0]!.lotSize || 1;
      const r2 = (n: number): number => Math.round(n * 100) / 100;
      return [{ name, group: buildupGroup(changePct, oiPct), price: near.last_price, changePct: r2(changePct), oiPct: r2(oiPct), premiumPct: spot ? r2(((near.last_price - spot) / spot) * 100) : null, volumeLots: Math.round((near.volume ?? 0) / lot) }];
    });
    this.state = { ...this.state, running: false, ready: true, at: this.now(), rows };
  }

  /** what is known now; starts a fresh read in the background when asked and none is running */
  buildup(refresh = false): BuildState {
    const day = this.d.day();
    const stale = !this.state.at || this.now() - this.state.at > 5 * 60000;
    if (!this.state.running && this.d.book() && (refresh || (stale && !this.state.error))) {
      this.state = { ...this.state, running: true, error: null };
      void this.d.background(() => this.scan(day)).catch((e: Error) => { this.state = { ...this.state, running: false, error: e.message }; });
    }
    return this.state;
  }
}
