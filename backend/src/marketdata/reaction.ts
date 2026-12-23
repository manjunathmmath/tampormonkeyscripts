import type { Candle } from '../kite/client.js';
import { ATR_LEN, rangeAt, splitDays } from '../engine/entryOdds.js';
import { KINDS, MIN_CASES, holdRates, pct, reachRate, recordedHoldRates, retraceLeg, type LevelKind, type Mark, type Rate } from '../engine/reaction.js';
import type { SrResultView } from './outlook.js';

const LOOKBACK_DAYS = 85;
type Req = { name: string; day: string; asOf?: string };

export interface ReactionDeps {
  history: { candles(q: { token: number; interval: '5minute'; from: string; to: string; asOf?: string }): Promise<Candle[]> };
  tokens: () => Record<string, number>;
  levels: (r: Req) => Promise<SrResultView | null>;
  /** the walls and max pain the recorder saved for a name, one entry per past day */
  recorded?: (name: string, before: string) => { day: string; marks: Mark[] }[];
}
export interface ReactionZone {
  price: number;
  distPct: number;
  strength: number;
  /** what the zone is made of, nearest first */
  sources: string[];
  /** how often price travelled this far from this time of day on past days */
  reach: { n: number; pct: number | null };
  /** how often a past first touch of the same kind of level turned back; null when the zone has no source with history */
  hold: { n: number; pct: number | null; kind: LevelKind } | null;
}
export interface ReactionView {
  name: string;
  day: string;
  asOf: string | null;
  spot: number;
  days: number;
  /** the share of past first touches of any previous-day level that turned back, as a yardstick */
  base: { res: number | null; sup: number | null };
  up: ReactionZone[];
  down: ReactionZone[];
  /** pullback levels (38 / 50 / 62 percent) of today's move, each with how often price travelled that far from now on past days */
  retrace?: { up: boolean; from: number; to: number; levels: { pct: number; price: number; distPct: number; reach: { n: number; pct: number | null } }[] };
  why?: string;
}

export interface ReachItem {
  price: number;
  up: boolean;
  distPct: number;
  /** past days compared, and the share that travelled this far from the same time of day */
  n: number;
  pct: number | null;
}
export interface ReachView { name: string; day: string; asOf: string | null; spot: number; days: number; items: ReachItem[]; why?: string }

const ALL_KINDS: LevelKind[] = [...KINDS, 'OI wall', 'Max pain'];
const kindOf = (src: string): LevelKind | null => ALL_KINDS.find((k) => src.startsWith(k)) ?? null;
const sum = (rs: Rate[]): Rate => ({ n: rs.reduce((a, r) => a + r.n, 0), hit: rs.reduce((a, r) => a + r.hit, 0) });

/** The Stop / reverse layer of the chart: for the nearest zones above and below price, how likely price is to get there and how often such a level turned it back. Past frequencies, not a forecast. */
export class ReactionService {
  constructor(private readonly d: ReactionDeps) {}

  async load(req: Req): Promise<ReactionView> {
    const empty = (why: string, spot = 0): ReactionView => ({ name: req.name, day: req.day, asOf: req.asOf ?? null, spot, days: 0, base: { res: null, sup: null }, up: [], down: [], why });
    const sr = await this.d.levels(req);
    if (!sr) return empty('Waiting for price and levels.');
    const token = this.d.tokens()[req.name];
    if (!token) return empty('No price history for this name.', sr.spot);
    const from = new Date(Date.parse(`${req.day}T00:00:00Z`) - LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);
    const all = splitDays(await this.d.history.candles({ token, interval: '5minute', from, to: req.day, asOf: req.asOf }));
    const past = all.filter((x) => String(x[0]![0]).slice(0, 10) < req.day);
    const today = all.find((x) => String(x[0]![0]).slice(0, 10) === req.day);
    if (past.length < 10) return empty('Not enough past candles yet.', sr.spot);
    // the same time of day in every past day: the index of today's latest candle (the open when today has none yet)
    const i = Math.max(0, (today?.length ?? 1) - 1);
    const base = today && today.length >= ATR_LEN ? today : past[past.length - 1]!;
    const atr = rangeAt(base, Math.min(i, base.length - 1));
    if (!(atr > 0)) return empty('Not enough candles to measure a range.', sr.spot);
    const byDay = new Map(past.map((x) => [String(x[0]![0]).slice(0, 10), x]));
    const rec = (this.d.recorded?.(req.name, req.day) ?? []).flatMap((r) => (byDay.has(r.day) ? [{ candles: byDay.get(r.day)!, marks: r.marks }] : []));
    const hr = { ...holdRates(past), ...recordedHoldRates(rec) };
    const poolRes = sum(KINDS.map((k) => hr[k].res));
    const poolSup = sum(KINDS.map((k) => hr[k].sup));
    const make = (z: SrResultView['zones'][number], up: boolean): ReactionZone => {
      const r = reachRate(past, i, Math.abs(z.price - sr.spot) / atr, up);
      const kinds = [...new Set(z.items.map((x) => kindOf(x.src)).filter((x): x is LevelKind => !!x))];
      const best = kinds.map((k) => ({ k, r: up ? hr[k].res : hr[k].sup })).sort((a, b) => b.r.n - a.r.n)[0];
      return {
        price: z.price,
        distPct: Math.round(((z.price - sr.spot) / sr.spot) * 10000) / 100,
        strength: z.strength,
        sources: [...z.items].sort((a, b) => b.w - a.w).map((x) => x.src),
        reach: { n: r.n, pct: r.n >= MIN_CASES ? Math.round((r.hit / r.n) * 100) : null },
        hold: best ? { n: best.r.n, pct: pct(best.r), kind: best.k } : null,
      };
    };
    const above = sr.zones.filter((z) => z.price > sr.spot).sort((a, b) => a.price - b.price).slice(0, 3);
    const below = sr.zones.filter((z) => z.price < sr.spot).sort((a, b) => b.price - a.price).slice(0, 3);
    const leg = today ? retraceLeg(today, sr.spot, atr) : null;
    const retrace = leg ? { up: leg.up, from: leg.from, to: leg.to, levels: leg.levels.map((l) => {
      const r = reachRate(past, i, Math.abs(l.price - sr.spot) / atr, l.price > sr.spot);
      return { pct: l.pct, price: l.price, distPct: Math.round(((l.price - sr.spot) / sr.spot) * 10000) / 100, reach: { n: r.n, pct: r.n >= MIN_CASES ? Math.round((r.hit / r.n) * 100) : null } };
    }) } : undefined;
    return { name: req.name, day: req.day, asOf: req.asOf ?? null, spot: sr.spot, days: past.length, base: { res: pct(poolRes), sup: pct(poolSup) }, up: above.map((z) => make(z, true)), down: below.map((z) => make(z, false)), retrace };
  }

  /** For any prices: how often, on past days at this time of day, price travelled that far (in ranges) up or down before the close. Past frequencies, not a forecast. */
  async reachAt(req: Req, prices: number[]): Promise<ReachView> {
    const empty = (why: string, spot = 0): ReachView => ({ name: req.name, day: req.day, asOf: req.asOf ?? null, spot, days: 0, items: [], why });
    const sr = await this.d.levels(req);
    if (!sr) return empty('Waiting for price and levels.');
    const token = this.d.tokens()[req.name];
    if (!token) return empty('No price history for this name.', sr.spot);
    const from = new Date(Date.parse(`${req.day}T00:00:00Z`) - LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);
    const all = splitDays(await this.d.history.candles({ token, interval: '5minute', from, to: req.day, asOf: req.asOf }));
    const past = all.filter((x) => String(x[0]![0]).slice(0, 10) < req.day);
    const today = all.find((x) => String(x[0]![0]).slice(0, 10) === req.day);
    if (past.length < 10) return empty('Not enough past candles yet.', sr.spot);
    const i = Math.max(0, (today?.length ?? 1) - 1);
    const base = today && today.length >= ATR_LEN ? today : past[past.length - 1]!;
    const atr = rangeAt(base, Math.min(i, base.length - 1));
    if (!(atr > 0)) return empty('Not enough candles to measure a range.', sr.spot);
    const items = [...new Set(prices.filter((p) => Number.isFinite(p) && p > 0))].slice(0, 40).map((price): ReachItem => {
      const up = price > sr.spot;
      const r = reachRate(past, i, Math.abs(price - sr.spot) / atr, up);
      return { price, up, distPct: Math.round(((price - sr.spot) / sr.spot) * 10000) / 100, n: r.n, pct: r.n >= MIN_CASES ? Math.round((r.hit / r.n) * 100) : null };
    });
    return { name: req.name, day: req.day, asOf: req.asOf ?? null, spot: sr.spot, days: past.length, items };
  }
}
