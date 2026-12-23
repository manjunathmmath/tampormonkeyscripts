import { fresh, step, tally, type Call, type TradeState, type TradeCandle, type TradePlan } from '../engine/tradeNow.js';
import type { Candle } from '../kite/client.js';
import type { KeyValueStore } from '../store/fileStore.js';

export const TRADE_NAMES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
export interface RecordedCall extends Call { day: string; name: string }
export interface TradeNowDeps {
  plan: (name: string, day: string) => Promise<{ ok: boolean; spot?: number; plan?: { long: boolean; entryPx: number; stop: number; t1: { price: number } | null } | null }>;
  lean: (name: string, day: string) => Promise<number>;
  futures: (name: string, day: string) => Promise<number>;
  candles: (name: string, day: string) => Promise<Candle[]>;
  /** true while NSE trades on the real day */
  open: () => boolean;
  store: KeyValueStore;
  raise: (x: { name: string; kind: 'PLAN'; title: string; text: string }) => void;
  now?: () => number;
}
type Saved = TradeState & { day: string; at: number };

export class TradeNowService {
  private busy = false;
  constructor(private readonly d: TradeNowDeps) {}
  private now(): number { return (this.d.now ?? Date.now)(); }
  private ist(): { day: string; hm: string } {
    const s = new Date(this.now() + 19800000).toISOString();
    return { day: s.slice(0, 10), hm: s.slice(11, 16) };
  }
  private states(): Record<string, Saved> { return this.d.store.get<Record<string, Saved>>('tradenow.state') ?? {}; }
  calls(): RecordedCall[] { return this.d.store.get<RecordedCall[]>('tradenow.calls') ?? []; }

  view(name: string): { state: Saved | null; open: boolean; record: ReturnType<typeof tally>; recent: RecordedCall[]; days: number } {
    const s = this.states()[name];
    const mine = this.calls().filter((c) => c.name === name);
    return {
      state: s && s.day === this.ist().day ? s : null,
      open: this.d.open(),
      record: tally(mine),
      recent: mine.slice(-10).reverse(),
      days: new Set(mine.map((c) => c.day)).size,
    };
  }

  async tick(): Promise<void> {
    if (this.busy || !this.d.open()) return;
    this.busy = true;
    try {
      const { day, hm } = this.ist();
      // one lean per index, read together, so "2 of 3" compares readings of the same moment
      const leans = await Promise.all(TRADE_NAMES.map((n) => this.d.lean(n, day).catch(() => 0)));
      for (const [k, name] of TRADE_NAMES.entries()) {
        await this.one(name, day, hm, leans[k]!, leans.filter((l) => l === leans[k]).length).catch(() => undefined);
      }
    } finally {
      this.busy = false;
    }
  }

  private async one(name: string, day: string, hm: string, lean: number, same: number): Promise<void> {
    const o = await this.d.plan(name, day);
    if (!o.spot) return; // no price: keep the last card rather than guess
    const now = this.now();
    const futures = await this.d.futures(name, day).catch(() => 0);
    const raw = await this.d.candles(name, day);
    const candles: TradeCandle[] = raw
      .map((k) => ({ t: Date.parse(String(k[0])), high: k[2], low: k[3], close: k[4] }))
      .filter((k) => k.t + 300000 <= now);
    const p = o.ok ? o.plan : null;
    const plan: TradePlan | null = p && p.t1 ? { long: p.long, entry: p.entryPx, stop: p.stop, t1: p.t1.price } : null;
    const held = this.states()[name];
    const prev = held && held.day === day ? held : fresh(now);
    const { state, closed } = step(prev, { now, hm, price: o.spot, lean, futures, same, plan, candles });
    this.d.store.set('tradenow.state', { ...this.states(), [name]: { ...state, day, at: now } });
    if (closed) this.d.store.set('tradenow.calls', [...this.calls(), { ...closed, day, name }].slice(-1000));
    if (state.phase !== prev.phase && (state.phase === 'ENTER' || state.phase === 'EXIT')) {
      this.d.raise({ name, kind: 'PLAN', title: `${state.phase === 'ENTER' ? '🟢' : '🏁'} ${name}: ${state.phase === 'ENTER' ? 'ENTER NOW' : 'EXIT'}`, text: `${state.text}${state.phase === 'ENTER' && state.levels ? ` Stop ${Math.round(state.levels.stop)}, target ${Math.round(state.levels.t1)}.` : ''}` });
    }
  }
}
