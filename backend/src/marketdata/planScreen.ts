import { pickBoard, scoreStock, type ScreenPick } from '../engine/planScreen.js';

export interface PlanScreenDeps {
  stocks: () => string[];
  /** the 9:15 zone of each scanned name for a day */
  zones: (day: string) => Record<string, string | undefined>;
  /** start the 9:15 scan of a day when it has not run */
  scan: (day: string) => void;
  quote: (keys: string[]) => Promise<Record<string, unknown>>;
}

export interface PlanScreenResult {
  day: string;
  /** the 9:15 scan is still running: ask again shortly */
  scanning: boolean;
  scanned: number;
  total: number;
  picks: ScreenPick[];
  rest: ScreenPick[];
}

interface Quote { last_price: number; volume?: number; ohlc: { open: number; close: number } }

export class PlanScreenService {
  constructor(private readonly d: PlanScreenDeps) {}

  async load(day: string): Promise<PlanScreenResult> {
    const stocks = this.d.stocks();
    const zones = this.d.zones(day);
    const scanned = stocks.filter((n) => zones[n]).length;
    const empty = { day, scanned, total: stocks.length, picks: [], rest: [] };
    if (!stocks.length || scanned < stocks.length * 0.8) {
      if (stocks.length) this.d.scan(day);
      return { ...empty, scanning: true };
    }
    const names = stocks.filter((n) => zones[n] && zones[n] !== 'B/W');
    const keys = ['NSE:NIFTY 50', ...names.map((n) => `NSE:${n}`)];
    const quotes: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i += 400) Object.assign(quotes, await this.d.quote(keys.slice(i, i + 400)));
    const nifty = quotes['NSE:NIFTY 50'] as Quote | undefined;
    const niftyPct = nifty?.ohlc.close ? ((nifty.last_price - nifty.ohlc.close) / nifty.ohlc.close) * 100 : 0;
    const scored = names.flatMap((name) => {
      const q = quotes[`NSE:${name}`] as Quote | undefined;
      const s = q?.last_price ? scoreStock({ name, zone: zones[name]!, ltp: q.last_price, open: q.ohlc.open, prevClose: q.ohlc.close, volume: q.volume ?? 0 }, niftyPct) : null;
      return s ? [s] : [];
    });
    return { day, scanning: false, scanned, total: stocks.length, ...pickBoard(scored) };
  }
}
