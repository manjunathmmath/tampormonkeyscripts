import { randomUUID } from 'node:crypto';
import type { KeyValueStore } from '../store/fileStore.js';

/** Your own record of trades, what they made, and a daily guard. It never places, changes or closes an order. */
export interface Trade {
  id: string;
  day: string; // YYYY-MM-DD (IST)
  time: string; // HH:MM or ''
  symbol: string;
  side: 'long' | 'short' | null;
  qty: number;
  entry: number | null;
  exit: number | null;
  stop: number | null;
  /** realised rupees as given (by Kite or typed); null = work it out from entry, exit and quantity */
  pnlGiven: number | null;
  /** this trade's own charges in rupees; null = the average from Settings */
  charges?: number | null;
  setup: string;
  mistake: string;
  note: string;
  source: 'manual' | 'kite';
}
/** pnl is after charges; gross is before them */
export interface TradeRow extends Trade { pnl: number | null; gross: number | null; cost: number; r: number | null }
export interface Group { key: string; trades: number; pnl: number; winRate: number | null }
export interface Stats {
  trades: number; open: number; wins: number; losses: number; winRate: number | null; pnl: number;
  avgWin: number | null; avgLoss: number | null; profitFactor: number | null; expectancy: number | null;
  avgR: number | null; rCount: number; maxDrawdown: number;
}
export interface Guard { day: string; pnl: number; trades: number; maxDailyLoss: number; maxTrades: number; lossHit: boolean; tradesHit: boolean }
export interface JournalView {
  trades: TradeRow[];
  stats: Stats;
  bySetup: Group[];
  review: { mistakes: Group[]; weekdays: Group[]; hours: Group[]; sides: Group[] };
  charges: number;
  byDay: { day: string; pnl: number; total: number }[];
  guard: Guard;
}

export interface KiteDayPosition { tradingsymbol: string; exchange: string; product?: string; quantity: number; buy_quantity?: number; buy_price?: number; sell_price?: number; pnl?: number }
export interface JournalDeps {
  store: KeyValueStore;
  positions(): Promise<{ day?: unknown[]; net?: unknown[] }>;
  limits(): { maxDailyLoss: number; maxTrades: number };
  charges?(): number;
  now?: () => number;
}

const KEY = 'journal';
const r2 = (x: number): number => Math.round(x * 100) / 100;
export const istDay = (ms: number): string => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);

export function pnlOf(t: Trade): number | null {
  if (t.pnlGiven !== null) return t.pnlGiven;
  if (t.side === null || t.entry === null || t.exit === null || !t.qty) return null;
  return r2((t.side === 'long' ? t.exit - t.entry : t.entry - t.exit) * t.qty);
}
/** The result (before charges) as a multiple of what was risked to the stop; null without a usable stop. */
export function rOf(t: Trade): number | null {
  const pnl = pnlOf(t);
  if (pnl === null || t.entry === null || t.stop === null || !t.qty) return null;
  const risk = Math.abs(t.entry - t.stop) * t.qty;
  return risk > 0 ? r2(pnl / risk) : null;
}

export function statsOf(rows: TradeRow[]): Stats {
  const done = [...rows].filter((t) => t.pnl !== null).sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
  const wins = done.filter((t) => t.pnl! > 0);
  const losses = done.filter((t) => t.pnl! < 0);
  const sum = (a: TradeRow[]): number => a.reduce((s, t) => s + t.pnl!, 0);
  const won = sum(wins);
  const lost = -sum(losses);
  const rs = done.filter((t) => t.r !== null);
  let total = 0, peak = 0, dd = 0;
  for (const t of done) {
    total += t.pnl!;
    peak = Math.max(peak, total);
    dd = Math.max(dd, peak - total);
  }
  return {
    trades: done.length, open: rows.length - done.length, wins: wins.length, losses: losses.length,
    winRate: done.length ? r2((wins.length / done.length) * 100) : null,
    pnl: r2(total),
    avgWin: wins.length ? r2(won / wins.length) : null,
    avgLoss: losses.length ? r2(lost / losses.length) : null,
    profitFactor: lost > 0 ? r2(won / lost) : null,
    expectancy: done.length ? r2(total / done.length) : null,
    avgR: rs.length ? r2(rs.reduce((s, t) => s + t.r!, 0) / rs.length) : null,
    rCount: rs.length,
    maxDrawdown: r2(dd),
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Closed trades grouped by what `keyOf` says (null = left out), worst result first. */
export function groupBy(rows: TradeRow[], keyOf: (t: TradeRow) => string | null): Group[] {
  const m = new Map<string, TradeRow[]>();
  for (const t of rows) {
    const k = t.pnl === null ? null : keyOf(t);
    if (k !== null) m.set(k, [...(m.get(k) ?? []), t]);
  }
  return [...m.entries()].map(([key, a]) => { const s = statsOf(a); return { key, trades: s.trades, pnl: s.pnl, winRate: s.winRate }; }).sort((a, b) => a.pnl - b.pnl);
}

const numOrNull = (v: unknown, name: string): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} is not a number`);
  return n;
};
const text = (v: unknown, max: number): string => String(v ?? '').trim().slice(0, max);

export class JournalService {
  private readonly now: () => number;
  constructor(private readonly d: JournalDeps) {
    this.now = d.now ?? Date.now;
  }
  private all(): Trade[] {
    return this.d.store.get<Trade[]>(KEY) ?? [];
  }

  /** Adds a trade, or changes the one with the same id. */
  save(input: Record<string, unknown>): Trade {
    const list = [...this.all()];
    const at = typeof input.id === 'string' ? list.findIndex((t) => t.id === input.id) : -1;
    if (input.id && at < 0) throw new Error('no such trade');
    const v: Record<string, unknown> = { ...(at >= 0 ? list[at] : {}), ...input };
    const symbol = text(v.symbol, 40).toUpperCase();
    if (!symbol) throw new Error('symbol is required');
    const day = text(v.day, 10) || istDay(this.now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('day must be YYYY-MM-DD');
    const qty = numOrNull(v.qty, 'quantity') ?? 0;
    if (qty < 0) throw new Error('quantity cannot be negative');
    const t: Trade = {
      id: at >= 0 ? list[at]!.id : randomUUID(),
      day, time: /^\d{2}:\d{2}$/.test(text(v.time, 5)) ? text(v.time, 5) : '',
      symbol, side: v.side === 'long' || v.side === 'short' ? v.side : null, qty,
      entry: numOrNull(v.entry, 'entry'), exit: numOrNull(v.exit, 'exit'), stop: numOrNull(v.stop, 'stop'),
      pnlGiven: numOrNull(v.pnlGiven, 'P&L'),
      charges: numOrNull(v.charges, 'charges'),
      setup: text(v.setup, 40), mistake: text(v.mistake, 80), note: text(v.note, 1000),
      source: at >= 0 ? list[at]!.source : 'manual',
    };
    if (at >= 0) list[at] = t;
    else list.push(t);
    this.d.store.set(KEY, list);
    return t;
  }

  remove(id: string): boolean {
    const list = this.all();
    const next = list.filter((t) => t.id !== id);
    if (next.length === list.length) return false;
    this.d.store.set(KEY, next);
    return true;
  }

  /** Brings in the positions closed today, as Kite reports them. Your notes on an earlier import are kept. */
  async importToday(): Promise<{ added: number; updated: number; stillOpen: number }> {
    const day = istDay(this.now());
    const raw = await this.d.positions();
    const rows = ((raw.day ?? []) as KiteDayPosition[]).filter((p) => p?.tradingsymbol && (p.buy_quantity ?? 0) > 0);
    const list = [...this.all()];
    let added = 0, updated = 0, stillOpen = 0;
    for (const p of rows) {
      if (p.quantity !== 0) { stillOpen++; continue; }
      const id = `kite-${day}-${p.exchange}-${p.tradingsymbol}-${p.product ?? ''}`;
      const at = list.findIndex((t) => t.id === id);
      const base: Trade = at >= 0 ? list[at]! : { id, day, time: '', symbol: p.tradingsymbol, side: null, qty: 0, entry: null, exit: null, stop: null, pnlGiven: null, setup: '', mistake: '', note: '', source: 'kite' };
      // Kite gives the average buy and sell price but not which came first, so the side is left for you to set
      const t: Trade = { ...base, qty: p.buy_quantity!, pnlGiven: r2(p.pnl ?? 0), entry: base.side === 'short' ? p.sell_price ?? null : p.buy_price ?? null, exit: base.side === 'short' ? p.buy_price ?? null : p.sell_price ?? null };
      if (at >= 0) { list[at] = t; updated++; }
      else { list.push(t); added++; }
    }
    this.d.store.set(KEY, list);
    return { added, updated, stillOpen };
  }

  view(): JournalView {
    const flat = Math.max(0, this.d.charges?.() ?? 0);
    const rows: TradeRow[] = this.all().map((t) => {
      const gross = pnlOf(t);
      const cost = gross === null ? 0 : t.charges ?? flat;
      return { ...t, gross, cost, pnl: gross === null ? null : r2(gross - cost), r: rOf(t) };
    }).sort((a, b) => (b.day + b.time).localeCompare(a.day + a.time));
    const days = new Map<string, number>();
    for (const t of rows) if (t.pnl !== null) days.set(t.day, (days.get(t.day) ?? 0) + t.pnl);
    let total = 0;
    const byDay = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, pnl]) => ({ day, pnl: r2(pnl), total: r2((total += pnl)) }));
    const today = istDay(this.now());
    const mine = rows.filter((t) => t.day === today);
    const todayPnl = r2(mine.reduce((s, t) => s + (t.pnl ?? 0), 0));
    const { maxDailyLoss, maxTrades } = this.d.limits();
    return {
      trades: rows,
      stats: statsOf(rows),
      bySetup: groupBy(rows, (t) => t.setup || 'Not tagged').reverse(),
      review: {
        mistakes: groupBy(rows, (t) => t.mistake || 'None noted'),
        weekdays: groupBy(rows, (t) => WEEKDAYS[new Date(`${t.day}T00:00:00Z`).getUTCDay()]!),
        hours: groupBy(rows, (t) => (t.time ? `${t.time.slice(0, 2)}:00` : null)),
        sides: groupBy(rows, (t) => t.side),
      },
      charges: r2(rows.reduce((x, t) => x + t.cost, 0)),
      byDay,
      guard: { day: today, pnl: todayPnl, trades: mine.length, maxDailyLoss, maxTrades, lossHit: maxDailyLoss > 0 && todayPnl <= -maxDailyLoss, tradesHit: maxTrades > 0 && mine.length >= maxTrades },
    };
  }
}
