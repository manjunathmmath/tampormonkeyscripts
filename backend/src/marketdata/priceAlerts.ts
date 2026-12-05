import { randomUUID } from 'node:crypto';
import type { KeyValueStore } from '../store/fileStore.js';

/** Your own price levels: one message when the live price reaches one. It only tells you; it never touches an order. */
export interface PriceAlert { id: string; name: string; op: 'above' | 'below'; price: number; note: string; createdAt: number; firedAt: number | null }
export interface PriceAlertRow extends PriceAlert { ltp: number | null; awayPct: number | null }

export interface PriceAlertDeps {
  store: KeyValueStore;
  /** names the app has a live price for */
  names(): string[];
  /** the current price from the live feed, or null when there is none or the feed is quiet */
  ltp(name: string): number | null;
  /** is that name's market inside its hours */
  open(name: string, now: number): boolean;
  /** asks the live feed to follow these names */
  follow(names: string[]): void;
  raise(a: { name: string; title: string; text: string }): void;
  now?: () => number;
}

const KEY = 'price-alerts';
const MAX = 100;
const reached = (a: { op: 'above' | 'below'; price: number }, ltp: number): boolean => (a.op === 'above' ? ltp >= a.price : ltp <= a.price);

export class PriceAlertService {
  private readonly now: () => number;
  constructor(private readonly d: PriceAlertDeps) {
    this.now = d.now ?? Date.now;
  }
  private all(): PriceAlert[] {
    return this.d.store.get<PriceAlert[]>(KEY) ?? [];
  }

  add(input: { name?: unknown; op?: unknown; price?: unknown; note?: unknown }): PriceAlert {
    const name = String(input.name ?? '').trim().toUpperCase();
    if (!this.d.names().includes(name)) throw new Error(`${name || 'That name'} has no live price here; pick one from the list`);
    if (input.op !== 'above' && input.op !== 'below') throw new Error('choose above or below');
    const price = Number(input.price);
    if (!Number.isFinite(price) || price <= 0) throw new Error('the price must be a number above zero');
    const ltp = this.d.ltp(name);
    if (ltp !== null && reached({ op: input.op, price }, ltp)) throw new Error(`${name} is at ${ltp}, already ${input.op} ${price}`);
    const list = this.all();
    if (list.length >= MAX) throw new Error(`keep up to ${MAX} alerts; remove some first`);
    const a: PriceAlert = { id: randomUUID(), name, op: input.op, price, note: String(input.note ?? '').trim().slice(0, 120), createdAt: this.now(), firedAt: null };
    this.d.store.set(KEY, [...list, a]);
    this.d.follow([name]);
    return a;
  }

  remove(id: string): boolean {
    const list = this.all();
    const next = list.filter((a) => a.id !== id);
    if (next.length === list.length) return false;
    this.d.store.set(KEY, next);
    return true;
  }

  view(): { alerts: PriceAlertRow[]; names: string[] } {
    return {
      names: this.d.names().sort(),
      alerts: this.all().map((a) => {
        const ltp = this.d.ltp(a.name);
        return { ...a, ltp, awayPct: ltp ? Math.round(((a.price - ltp) / ltp) * 10000) / 100 : null };
      }),
    };
  }

  /** one pass over the waiting alerts; each fires once. Returns how many fired. */
  tick(): number {
    const now = this.now();
    const list = this.all();
    const waiting = list.filter((a) => a.firedAt === null);
    if (!waiting.length) return 0;
    this.d.follow([...new Set(waiting.map((a) => a.name))]);
    let n = 0;
    const next = list.map((a) => {
      if (a.firedAt !== null || !this.d.open(a.name, now)) return a;
      const ltp = this.d.ltp(a.name);
      if (ltp === null || !reached(a, ltp)) return a;
      n++;
      this.d.raise({ name: a.name, title: `PRICE ALERT: ${a.name} ${a.op} ${a.price}`, text: `${a.name} is at ${ltp}.${a.note ? ` Your note: ${a.note}` : ''} Nothing is traded.` });
      return { ...a, firedAt: now };
    });
    if (n) this.d.store.set(KEY, next);
    return n;
  }
}
