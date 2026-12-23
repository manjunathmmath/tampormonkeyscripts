import { planHealth, type Health, type Status } from '../engine/planHealth.js';
import type { Candle } from '../kite/client.js';
import type { KeyValueStore } from '../store/fileStore.js';
import { inWindow } from './alerts.js';

interface PlanView { ok: boolean; spot?: number; plan?: { long: boolean; entryPx: number; stop: number; t1: { price: number } | null } | null }
export interface PlanHealthDeps {
  names: () => { name: string; mcx: boolean }[];
  plan: (name: string, day: string) => Promise<PlanView>;
  /** the signals' lean: 1 long, -1 short, 0 neither */
  lean: (name: string, day: string) => Promise<number>;
  futures: (name: string, day: string) => Promise<number>;
  candles: (name: string, day: string) => Promise<Candle[]>;
  /** support and resistance prices around the price now */
  levels?: (name: string, day: string) => Promise<number[]>;
  store: KeyValueStore;
  raise: (x: { name: string; kind: 'PLAN'; title: string; text: string }) => void;
  now?: () => number;
}
export interface Position { long: boolean; price: number; stop: number; t1: number | null; at: number; day: string; best?: number; levels?: number[]; reminded?: boolean }
export interface HealthEvent { day: string; t: string; name: string; status: Status; price: number; long: boolean; entry: number; r: number; mine: boolean; reason: string }
export interface HealthView extends Health { name: string; long: boolean; entry: number; stop: number; t1: number | null; price: number; at: number; mine: boolean; events: HealthEvent[] }
interface State { day: string; key: string; long: boolean; entry: number; entered: boolean; enteredAt: number; best: number; t1Hit: boolean; against: number; lastSlot: number; lastSpot: number; told: Status[] }

const IST = 19800000;
const WARN: Status[] = ['GOING AGAINST YOU', 'TREND CHANGED', 'PROTECT PROFIT', 'BOOK SOME?', 'STOPPED'];
const ICON: Partial<Record<Status, string>> = { 'GOING AGAINST YOU': '🟠', 'TREND CHANGED': '🔴', 'PROTECT PROFIT': '🔵', 'BOOK SOME?': '🔵', STOPPED: '❌' };

/**
 * The minute of the day (IST) for the closing reminder: 15:10 for NSE (before brokers square intraday positions off), and 15 minutes before
 * the MCX close, which is 23:30 while the US is on summer time (second Sunday of March to first Sunday of November) and 23:55 otherwise.
 */
export function reminderMinute(mcx: boolean, day: string): number {
  if (!mcx) return 15 * 60 + 10;
  const [y] = day.split('-').map(Number) as [number];
  const sunday = (month: number, nth: number): string => {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
    return new Date(Date.UTC(y, month, 1 + ((7 - first) % 7) + (nth - 1) * 7)).toISOString().slice(0, 10);
  };
  return (day >= sunday(2, 2) && day < sunday(10, 1) ? 23 * 60 + 30 : 23 * 60 + 55) - 15;
}

/**
 * Follows the plan of each index and commodity (or your own entry, after "I'm in") every pass and raises a warning when it turns: once per status for
 * each plan, through the normal alert list (banner, sound, Telegram). Messages only; nothing is traded.
 */
export class PlanHealthService {
  private readonly views = new Map<string, HealthView>();
  private readonly state = new Map<string, State>();
  constructor(private readonly d: PlanHealthDeps) {
    for (const [k, v] of d.store.get<[string, State][]>('health.state') ?? []) this.state.set(k, v);
  }

  private now(): number { return (this.d.now ?? Date.now)(); }
  private day(): string { return new Date(this.now() + IST).toISOString().slice(0, 10); }
  private positions(): Record<string, Position> { return this.d.store.get<Record<string, Position>>('health.pos') ?? {}; }
  log(): HealthEvent[] { return this.d.store.get<HealthEvent[]>('health.log') ?? []; }

  view(name: string): HealthView | null {
    const v = this.views.get(name);
    return v && new Date(v.at + IST).toISOString().slice(0, 10) === this.day() ? v : null;
  }
  all(): Record<string, HealthView> {
    return Object.fromEntries(this.d.names().flatMap(({ name }) => { const v = this.view(name); return v ? [[name, v]] : []; }));
  }

  /** "I'm in": follow your own entry with the plan's stop and target as they are now */
  async enter(name: string, price?: number, levels?: { long: boolean; stop: number; t1: number }): Promise<Position> {
    const day = this.day();
    const o = await this.d.plan(name, day);
    // the levels of a Trade now card are followed as given; otherwise the plan's as they are now
    const p = levels ? { long: levels.long, stop: levels.stop, t1: { price: levels.t1 } } : o.ok ? o.plan : null;
    if (!p || !o.spot) throw new Error('There is no plan to follow for this name right now.');
    const at = price && price > 0 ? price : o.spot;
    if ((at - p.stop) * (p.long ? 1 : -1) <= 0) throw new Error('That price is already past the plan’s stop.');
    const pos: Position = { long: p.long, price: at, stop: p.stop, t1: p.t1?.price ?? null, at: this.now(), day };
    this.d.store.set('health.pos', { ...this.positions(), [name]: pos });
    this.state.delete(name);
    await this.one(name);
    return pos;
  }
  async leave(name: string): Promise<void> {
    const all = this.positions();
    delete all[name];
    this.d.store.set('health.pos', all);
    this.state.delete(name);
    this.views.delete(name);
    // go straight back to following the plan, so the strip does not vanish until the next pass
    await this.one(name).catch(() => undefined);
  }

  private busy = false;
  async tick(): Promise<void> {
    // a slow pass must not run beside the next one
    if (this.busy) return;
    this.busy = true;
    try {
      for (const { name, mcx } of this.d.names()) {
        if (!inWindow(mcx, this.now())) continue;
        await this.one(name).catch(() => undefined);
      }
    } finally {
      this.busy = false;
    }
  }

  /** one reminder about 15 minutes before the close for a trade still marked as open */
  private remind(name: string, mcx: boolean, pos: Position, spot: number): boolean {
    if (pos.reminded) return true;
    const d = new Date(this.now() + IST);
    if (d.getUTCHours() * 60 + d.getUTCMinutes() < reminderMinute(mcx, this.day())) return false;
    const gain = Math.round((spot - pos.price) * (pos.long ? 1 : -1));
    this.d.raise({ name, kind: 'PLAN', title: `⏰ ${name}: market closes soon`, text: `Your ${pos.long ? 'long' : 'short'} from ${Math.round(pos.price)} is still marked open, ${gain >= 0 ? 'up' : 'down'} ${Math.abs(gain)} points. Close it, or decide to carry it overnight and accept the gap risk.` });
    return true;
  }

  private async one(name: string): Promise<void> {
    const mcx = !!this.d.names().find((n) => n.name === name)?.mcx;
    const now = this.now();
    const day = this.day();
    const o = await this.d.plan(name, day);
    const spot = o.spot;
    const held = this.positions()[name];
    const mine = held && held.day === day ? held : null;
    const plan = o.ok ? o.plan : null;
    if (!spot || (!mine && !plan)) {
      // the plan has gone: its strip goes too (a failed read keeps the last one)
      if (o.ok && spot) this.views.delete(name);
      return;
    }
    const long = mine ? mine.long : plan!.long;
    const entry = mine ? mine.price : plan!.entryPx;
    const stop = mine ? mine.stop : plan!.stop;
    const t1 = mine ? mine.t1 : plan!.t1?.price ?? null;
    const dir = long ? 1 : -1;
    const key = mine ? `mine|${mine.at}` : `${long}|${Math.round(entry)}|${Math.round(stop)}`;

    let st = this.state.get(name);
    if (!st || st.day !== day || st.key !== key) {
      // a plan that turned the other way while the last one had been entered is itself the warning
      if (st && st.day === day && !mine && st.entered && st.long !== long) {
        this.event({ day, t: '', name, status: 'TREND CHANGED', price: spot, long: st.long, entry: st.entry, r: 0, mine: false, reason: `The plan turned ${long ? 'long' : 'short'}.` }, 'The earlier plan is over: the rules say exit it.');
      }
      st = { day, key, long, entry, entered: !!mine, enteredAt: mine?.at ?? 0, best: mine?.best ?? entry, t1Hit: false, against: 0, lastSlot: 0, lastSpot: spot, told: [] };
      this.state.set(name, st);
    }
    // a plan not worth taking is never treated as entered, so it raises no warnings
    const poor = !mine && t1 != null && Math.abs(t1 - entry) < Math.abs(entry - stop);
    if (!poor && !st.entered && (Math.abs(spot - entry) / spot <= 0.0005 || (Math.min(st.lastSpot, spot) <= entry && entry <= Math.max(st.lastSpot, spot)))) {
      st.entered = true;
      st.enteredAt = now;
      st.best = spot;
    }
    if (mine) st.best = mine.best ?? mine.price;
    st.lastSpot = spot;
    if (st.entered) {
      if ((spot - st.best) * dir > 0) st.best = spot;
      if (t1 != null && (spot - t1) * dir >= 0) st.t1Hit = true;
    }

    const raw = await this.d.candles(name, day).catch(() => [] as Candle[]);
    // the newest candle is still forming until its five minutes are over
    const candles = raw.filter((k) => Date.parse(String(k[0])) + 300000 <= now);
    const slot = Math.floor(now / 300000);
    if (slot !== st.lastSlot) {
      st.lastSlot = slot;
      const lean = await this.d.lean(name, day).catch(() => 0);
      st.against = lean === -dir ? st.against + 1 : 0;
    }
    const futures = await this.d.futures(name, day).catch(() => 0);
    // levels are remembered, because one that price has passed moves to the other side of the list
    let levels: number[] = [];
    if (mine) {
      const fresh = await this.d.levels?.(name, day).catch(() => [] as number[]) ?? [];
      // "I'm out" may have been pressed while this pass was reading: do not put the position back
      if (this.positions()[name]?.at !== mine.at) return;
      levels = [...new Set([...(mine.levels ?? []), ...fresh.map((l) => Math.round(l * 100) / 100)])].slice(-60);
      this.d.store.set('health.pos', { ...this.positions(), [name]: { ...mine, best: st.best, levels, reminded: this.remind(name, mcx, mine, spot) } });
    }
    const h = planHealth({ long, entry, stop, t1, price: spot, candles, against: st.against, futures, entered: st.entered, minutesIn: st.entered ? Math.floor((now - st.enteredAt) / 60000) : 0, best: st.best, t1Hit: st.t1Hit, mine: !!mine, levels });

    // a warning is told once per plan; a stop on a plan you did not take is already told by the plan messages
    if (WARN.includes(h.status) && !st.told.includes(h.status) && (st.entered || h.status === 'TREND CHANGED') && !(h.status === 'STOPPED' && !mine)) {
      st.told.push(h.status);
      const risk = Math.abs(entry - stop) || 1;
      this.event({ day, t: '', name, status: h.status, price: spot, long, entry, r: st.entered ? Math.round((((spot - entry) * dir) / risk) * 100) / 100 : 0, mine: !!mine, reason: h.reason }, h.advice);
    }
    this.d.store.set('health.state', [...this.state]);
    this.views.set(name, { ...h, name, long, entry, stop, t1, price: spot, at: now, mine: !!mine, events: this.log().filter((e) => e.day === day && e.name === name) });
  }

  private event(e: HealthEvent, advice: string): void {
    const t = new Date(this.now() + IST).toISOString().slice(11, 16);
    const rec = { ...e, t };
    this.d.store.set('health.log', [...this.log(), rec].slice(-600));
    this.d.raise({ name: e.name, kind: 'PLAN', title: `${ICON[e.status] ?? '⚠️'} ${e.name}: ${e.status}`, text: `${e.mine ? 'Your ' : 'The '}${e.long ? 'long' : 'short'} (entry ${Math.round(e.entry)}). ${e.reason} ${advice}` });
  }
}
