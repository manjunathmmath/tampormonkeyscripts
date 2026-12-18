import type { Entity } from './recorder.js';
import type { OiRow } from '../engine/oi.js';

type Req = { name: string; day: string; asOf?: string };
/** the services the recorder reads (their own cached `load` calls, nothing new is fetched for it) */
export interface RecorderServices {
  score: { load(r: Req): Promise<any> };
  consensus: { load(r: Req): Promise<any> };
  levelProb: { load(r: Req): Promise<any> };
  oi: { analyse(r: Req): Promise<any>; chainRaw(r: Req): Promise<{ rows: OiRow[] }> };
  futures: { load(r: Req): Promise<any> };
  decisions: { finalVerdict(r: Req): Promise<any> };
  outlook: { plan(r: Req): Promise<any> };
  liveContext: { read(r: Req): Promise<any> };
  dailyView: { view(day: string, name: string): Promise<any> };
  market: { load(r: { day: string; asOf?: string }): Promise<any> };
  predict: { load(r: { day: string; asOf?: string }): Promise<any> };
  indexSync: { view(): Promise<any> };
  stocks: () => string[];
}

export const INDEX_NAMES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];

/** the services the MCX recorder reads, on top of the shared ones */
export interface McxServices extends RecorderServices {
  commodity: { levels(r: Req): Promise<any> };
  commodities: () => string[];
}

/**
 * One row per commodity per slot: the same reads as an index (score, consensus, level probability, option chain around the money, futures, the plan) plus the
 * commodity's own day (strike levels, 9:15 zone, volatility index). A part that does not apply to a name fails alone and is listed in the row's errors.
 */
export function buildMcxEntities(s: McxServices, day: string): Entity[] {
  const names = s.commodities();
  // the recorder finds the slots already saved by their market row, so a commodity slot has one too
  const market: Entity = { kind: 'market', name: 'MARKET', parts: { session: async () => ({ mcx: true, names }) } };
  return [market, ...names.map((name): Entity => {
    const r: Req = { name, day };
    return {
      kind: 'index',
      name,
      parts: {
        commodity: async () => {
          const c = (await s.commodity.levels(r)) as Record<string, unknown>;
          return { symbol: c.symbol, expiry: c.expiry, lotSize: c.lotSize, open: c.open, prevClose: c.prevClose, ltp: c.ltp, firstClose: c.firstClose, vol: c.vol, strikeMap: c.strikeMap, zone: c.zone, trend: c.trend };
        },
        score: async () => {
          const x = await s.score.load(r);
          return { zone: x.zone, parts: x.score, missing: x.missing, trend: x.trend, futures: x.futures, oi: x.oi };
        },
        consensus: async () => {
          const { score: _score, ...c } = (await s.consensus.load(r)) as Record<string, unknown>;
          void _score;
          return c;
        },
        levelProb: async () => {
          const { inputs, ...p } = (await s.levelProb.load(r)) as Record<string, unknown> & { inputs?: Record<string, unknown> };
          return { ...p, inputs: inputs ? { ltp: inputs.ltp, open: inputs.open, vixRange: inputs.vixRange, scoreTotal: inputs.scoreTotal, obvFlow: inputs.obvFlow } : null };
        },
        oi: oiPart(s, r, 10),
        futures: async () => {
          const f = (await s.futures.load(r)) as Record<string, unknown>;
          return { remark: f.remark, dir: f.dir, signals: f.signals, vwap: f.vwap, pChange: f.pChange, expiry: f.expiry, quote: f.quote, prev: f.prev };
        },
        plan: async () => s.outlook.plan(r),
      },
    };
  })];
}

/** the option chain around the money, as plain numbers (OBV and IV series stay in the app's own results) */
function chainAround(rows: OiRow[], n: number): { k: number; atm: boolean; ceOi: number; peOi: number; ceChg: number; peChg: number }[] {
  const at = rows.findIndex((r) => r.ATM_STRIKE);
  const mid = at >= 0 ? at : Math.floor(rows.length / 2);
  return rows.slice(Math.max(0, mid - n), mid + n + 1).map((r) => ({ k: Number(r.STRIKE), atm: !!r.ATM_STRIKE, ceOi: Number(r.OI_CE), peOi: Number(r.OI_PE), ceChg: Number(r.CHG_OI_CE), peChg: Number(r.CHG_OI_PE) }));
}

function oiPart(s: RecorderServices, req: Req, chainWidth: number): () => Promise<unknown> {
  return async () => {
    const o = await s.oi.analyse(req);
    const { rows: _rows, ...rest } = o as Record<string, unknown>;
    void _rows;
    const raw = chainWidth ? await s.oi.chainRaw(req).catch(() => null) : null;
    return { ...rest, chain: raw ? chainAround(raw.rows, chainWidth) : undefined };
  };
}

export function buildEntities(s: RecorderServices, day: string): Entity[] {
  const req = (name: string): Req => ({ name, day });
  const out: Entity[] = [];
  for (const name of INDEX_NAMES) {
    const r = req(name);
    out.push({
      kind: 'index',
      name,
      parts: {
        score: async () => {
          const x = await s.score.load(r);
          return { zone: x.zone, parts: x.score, missing: x.missing, trend: x.trend, futures: x.futures, oi: x.oi };
        },
        consensus: async () => {
          const { score: _score, ...c } = (await s.consensus.load(r)) as Record<string, unknown>;
          void _score;
          return c;
        },
        levelProb: async () => {
          const { inputs, ...p } = (await s.levelProb.load(r)) as Record<string, unknown> & { inputs?: Record<string, unknown> };
          return { ...p, inputs: inputs ? { ltp: inputs.ltp, open: inputs.open, vixRange: inputs.vixRange, scoreTotal: inputs.scoreTotal, obvFlow: inputs.obvFlow } : null };
        },
        oi: oiPart(s, r, 10),
        futures: async () => {
          const f = (await s.futures.load(r)) as Record<string, unknown>;
          return { remark: f.remark, dir: f.dir, signals: f.signals, vwap: f.vwap, pChange: f.pChange, expiry: f.expiry, quote: f.quote, prev: f.prev };
        },
        finalVerdict: async () => {
          const v = (await s.decisions.finalVerdict(r)) as Record<string, unknown>;
          return { call: v.call, conf: v.conf, dir: v.dir, headline: v.headline, action: v.action, why: v.why, warn: v.warn, entryBlocked: v.entryBlocked, marketSignal: v.marketSignal };
        },
        plan: async () => s.outlook.plan(r),
        liveContext: async () => s.liveContext.read(r),
        daily: async () => (await s.dailyView.view(day, name)).trend,
      },
    });
  }
  out.push({
    kind: 'market',
    name: 'MARKET',
    parts: {
      market: async () => {
        const m = (await s.market.load({ day })) as Record<string, unknown>;
        return { score: m.score, leading: m.leading, signal: m.signal, parts: m.parts, coverage: m.coverage, missing: m.missing, weighted50: m.weighted50, breadth50: m.breadth50, adCounts: m.adCounts, adWeighted: m.adWeighted, breakout: m.breakout };
      },
      combo: async () => {
        const p = (await s.predict.load({ day })) as Record<string, unknown>;
        return { comboKey: p.comboKey, strat: p.strat, comboStats: p.comboStats, nudges: p.nudges, bullP: p.bullP, bearP: p.bearP, sidewaysP: p.sidewaysP, vixRegime: p.vixRegime, noTrade: p.noTrade, atVIXU: p.atVIXU, atVIXL: p.atVIXL, confidence: p.confidence, unvalidated: p.unvalidated };
      },
      indexSync: async () => {
        const v = (await s.indexSync.view()) as Record<string, unknown> & { today?: unknown[] };
        return { at: v.at, states: v.states, side: v.side, guard: v.guard, advice: v.advice, against: v.against, signalsToday: v.today?.length ?? 0 };
      },
    },
  });
  for (const name of s.stocks()) {
    const r = req(name);
    out.push({
      kind: 'stock',
      name,
      parts: {
        score: async () => {
          const x = await s.score.load(r);
          return { zone: x.zone, parts: x.score, trend: x.trend, futures: x.futures, oi: x.oi };
        },
        consensus: async () => {
          const c = (await s.consensus.load(r)) as Record<string, unknown>;
          return { net: c.net, agree: c.agree, voting: c.voting, thin: c.thin, outcome: c.outcome };
        },
        oi: oiPart(s, r, 4),
      },
    });
  }
  return out;
}
