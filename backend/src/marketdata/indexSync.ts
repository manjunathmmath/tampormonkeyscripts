import { NAMES, against, agreed, entryAdvice, follow, indexState, summarise, type IndexState, type RuleSummary, type Signal } from '../engine/indexSync.js';
import type { Candle } from '../kite/client.js';

const KEY = 'index-sync-log';
const KEEP_DAYS = 90;
/** a read older than this is made again when the screen asks */
const FRESH_MS = 45_000;

type Req = { name: string; day: string };

export interface IndexSyncDeps {
  consensus: { load(r: Req): Promise<{ outcome: string }> };
  plan: (r: Req) => Promise<unknown>;
  /** true when the market guard says no trade */
  guard: (day: string) => Promise<boolean>;
  /** today's 5-minute candles of an index */
  candles: (name: string, day: string) => Promise<Candle[]>;
  store: { get<T>(key: string): T | undefined | null; set(key: string, value: unknown): void };
  day: () => string;
  /** is NSE trading now, and the IST time */
  clock: () => { open: boolean; time: string };
}

export interface IndexSyncView {
  day: string;
  at: string;
  states: IndexState[];
  side: -1 | 0 | 1;
  guard: boolean;
  advice: { name: string; enter: boolean; why: string }[];
  /** how many call against a long and against a short */
  against: { long: number; short: number };
  today: Signal[];
  summary: { two: RuleSummary; three: RuleSummary };
  logged: number;
  /** signals are only recorded while NSE trades */
  recording: boolean;
}

export class IndexSyncService {
  private last: { at: number; view: IndexSyncView } | null = null;
  private running: Promise<IndexSyncView> | null = null;
  /** names that may not signal again until the three have stopped agreeing */
  private readonly wait = new Set<string>();

  constructor(private readonly d: IndexSyncDeps, private readonly now: () => number = Date.now) {}

  private log(): Signal[] {
    return this.d.store.get<Signal[]>(KEY) ?? [];
  }

  async view(): Promise<IndexSyncView> {
    if (this.last && this.now() - this.last.at < FRESH_MS && this.last.view.day === this.d.day()) return this.last.view;
    return this.read();
  }

  /** one read of the three: records new signals and follows the open ones while the market trades */
  read(): Promise<IndexSyncView> {
    this.running ??= this.readOnce().finally(() => { this.running = null; });
    return this.running;
  }

  private async readOnce(): Promise<IndexSyncView> {
    const day = this.d.day();
    const { open, time } = this.d.clock();
    const states: IndexState[] = [];
    for (const name of NAMES) {
      const r = { name, day };
      const cons = await this.d.consensus.load(r).catch(() => null);
      const o = (await this.d.plan(r).catch(() => null)) as { ok?: boolean; spot?: number; plan?: { long: boolean; entryPx: number; stop: number; t1: { price: number } | null } | null } | null;
      const plan = o?.ok && o.plan ? { long: o.plan.long, entry: o.plan.entryPx, stop: o.plan.stop, t1: o.plan.t1?.price ?? null } : null;
      states.push(indexState(name, cons?.outcome ?? '', o?.spot ?? null, plan));
    }
    const guard = await this.d.guard(day).catch(() => false);
    const side = agreed(states);
    const advice = entryAdvice(states, guard);

    let log = this.log();
    if (open) {
      let changed = false;
      for (let i = 0; i < log.length; i++) {
        const s = log[i]!;
        if (s.day !== day || (s.exit2 && s.exit3)) continue;
        const next = follow(s, states, await this.d.candles(s.name, day).catch(() => []), time);
        if (next.exit2 !== s.exit2 || next.exit3 !== s.exit3) {
          log[i] = next;
          changed = true;
        }
      }
      if (!side) this.wait.clear();
      for (const a of advice) {
        const x = states.find((s) => s.name === a.name)!;
        const held = log.some((s) => s.day === day && s.name === a.name && !(s.exit2 && s.exit3));
        if (held) { this.wait.add(a.name); continue; }
        // no new signal in the last quarter hour: there is no time left to follow it
        if (!a.enter || this.wait.has(a.name) || time < '09:20' || time >= '15:10' || !x.plan || x.price == null) continue;
        log.push({ day, name: a.name, dir: x.dir as 1 | -1, at: time, price: x.price, stop: x.plan.stop, t1: x.plan.t1, exit2: null, exit3: null });
        this.wait.add(a.name);
        changed = true;
      }
      if (changed) {
        const from = new Date(Date.parse(`${day}T00:00:00Z`) - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
        log = log.filter((s) => s.day >= from);
        this.d.store.set(KEY, log);
      }
    }
    const view: IndexSyncView = {
      day, at: time, states, side, guard, advice,
      against: { long: against(states, 1), short: against(states, -1) },
      today: log.filter((s) => s.day === day),
      summary: summarise(log),
      logged: log.length,
      recording: open,
    };
    this.last = { at: this.now(), view };
    return view;
  }
}
