import { ATR_LEN, countOdds, rangeAt, roundTripRupees, splitDays, type Odds } from '../engine/entryOdds.js';
import type { Candle } from '../kite/client.js';

const LOOKBACK_DAYS = 85;

export interface EntryReq { name: string; day: string; asOf?: string; long: boolean; price: number; entry: number; stop: number; t1: number; t2?: number }
export interface EntryRow {
  label: string;
  price: number;
  risk: number;
  reward: number;
  /** to the plan's first target */
  toT1: Odds;
  /** to a nearer exit: a gain equal to the risk */
  toOne: Odds;
}
export interface EntryOddsResult {
  ok: boolean;
  why?: string;
  /** the price from which the gain to target 1 is 1.5 times the risk */
  price15: number;
  /** round-trip cost in points of one futures lot, null when the lot is not known */
  costPoints: number | null;
  days: number;
  rows: EntryRow[];
  /** from the planned entry: each target against the stop, whatever the price is now */
  plan?: { t1: Odds; t2: Odds | null };
}

export interface EntryOddsDeps {
  tokens: () => Record<string, number>;
  history: { candles(q: { token: number; interval: '5minute'; from: string; to: string; asOf?: string }): Promise<Candle[]> };
  /** rupees per 1.00 of price for one futures lot */
  multiplier: (r: { name: string; day: string }) => number | null;
  isMcx: (name: string) => boolean;
}

export class EntryOddsService {
  constructor(private readonly d: EntryOddsDeps) {}

  async load(r: EntryReq): Promise<EntryOddsResult> {
    const price15 = (r.t1 + 1.5 * r.stop) / 2.5;
    const none = (why: string): EntryOddsResult => ({ ok: false, why, price15, costPoints: null, days: 0, rows: [] });
    const token = this.d.tokens()[r.name];
    if (!token) return none('No price history for this name.');
    const from = new Date(Date.parse(`${r.day}T00:00:00Z`) - LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);
    const all = splitDays(await this.d.history.candles({ token, interval: '5minute', from, to: r.day, asOf: r.asOf }));
    // the day itself is never part of the past cases
    const past = all.filter((x) => String(x[0]![0]).slice(0, 10) < r.day);
    const today = all.find((x) => String(x[0]![0]).slice(0, 10) === r.day);
    // early in the day the range comes from the last session
    const base = today && today.length >= ATR_LEN ? today : past[past.length - 1];
    const atr = base ? rangeAt(base, base.length - 1) : 0;
    if (!past.length || !(atr > 0)) return none('Not enough past candles.');
    const dir = r.long ? 1 : -1;
    const wanted: [string, number][] = [
      ['Price now', r.price],
      ['Gain = risk', (r.t1 + r.stop) / 2],
      ['Gain = 2 × risk', (r.t1 + 2 * r.stop) / 3],
      ['Planned entry', r.entry],
    ];
    const rows: EntryRow[] = [];
    for (const [label, price] of wanted) {
      const risk = (price - r.stop) * dir;
      const reward = (r.t1 - price) * dir;
      // beyond the stop or the target there is no trade at that price
      if (!(risk > 0) || !(reward > 0)) continue;
      if (rows.some((x) => Math.abs(x.price - price) < atr * 0.1)) continue;
      rows.push({ label, price, risk, reward, toT1: countOdds(past, r.long, risk / atr, reward / atr), toOne: countOdds(past, r.long, risk / atr, risk / atr) });
    }
    const planRisk = (r.entry - r.stop) * dir;
    const toward = (t: number | undefined): Odds | null => (t != null && planRisk > 0 && (t - r.entry) * dir > 0 ? countOdds(past, r.long, planRisk / atr, ((t - r.entry) * dir) / atr) : null);
    const first = toward(r.t1);
    const mult = this.d.multiplier({ name: r.name, day: r.day });
    return {
      ok: rows.length > 0,
      why: rows.length ? undefined : 'Price is beyond the stop or the target: the plan no longer applies.',
      price15,
      costPoints: mult ? Math.round((roundTripRupees(r.price * mult, this.d.isMcx(r.name)) / mult) * 100) / 100 : null,
      days: past.length,
      rows,
      plan: first ? { t1: first, t2: toward(r.t2) } : undefined,
    };
  }
}
