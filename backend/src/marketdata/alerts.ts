export interface Alert {
  id: number;
  at: number;
  name: string;
  kind: 'SHORT_COVERING' | 'LONG_UNWINDING' | 'ENTRY_ZONE' | 'LEVEL_NEAR' | 'LEVEL_AT' | 'PRICE' | 'NEWS' | 'EVENT' | 'SYSTEM' | 'PLAN';
  title: string;
  /** what to do about it */
  text: string;
  /** set when the signal moved away */
  clearedAt: number | null;
  /** held back (not shown): the state is tracked but no alert was raised yet */
  silent?: boolean;
}

type SqueezeLite = { signal: { active: boolean; type: string } };

import type { KeyValueStore } from '../store/fileStore.js';

export interface AlertDeps {
  squeeze: { load(r: { name: string; day: string }): Promise<unknown> };
  /** the real calendar day of a market */
  today: (mcx: boolean) => string;
  now?: () => number;
  /** optional message sender (Telegram); never required */
  notify?: (text: string) => Promise<void>;
  names?: { nse: string[]; mcx: string[] };
  /** the Probable trade plan of an index (null / not ok when none); used only when `outlookOn` is true */
  outlook?: (name: string) => Promise<{ ok?: boolean; spot?: number; plan?: { long: boolean; entryPx: number; stop: number; t1?: { price: number } | null; t2?: { price: number } | null } | null } | null>;
  outlookOn?: () => boolean;
  /** the names the entry-zone alert follows (default: the three indices) */
  entryNames?: () => { name: string; mcx: boolean }[];
  /** minutes to hold a repeat squeeze alert for the same name (a name that keeps flipping between short covering and long unwinding); 0 = off */
  holdMin?: () => number;
  /** send a message when a plan is replaced, entered, or reaches a target or its stop */
  planEventsOn?: () => boolean;
  /** keeps the alert list and what was already told across restarts */
  store?: KeyValueStore;
}

type PlanState = { day: string; key: string; status: 'wait' | 'in' | 'target1' | 'done'; spot: number };
interface Saved { list: Alert[]; seq: number; active: [string, Alert][]; raisedAt: [string, number][]; raisedKind: [string, Alert['kind']][]; heldN: [string, number][]; entrySeen: string[]; planState: [string, PlanState][] }

const IST = 330 * 60000;
/** Is the market inside the window the old script scans (NSE 09:20 to 15:30, MCX 09:05 to 23:55), Monday to Friday. */
export function inWindow(mcx: boolean, nowMs: number): boolean {
  const d = new Date(nowMs + IST);
  const dow = d.getUTCDay();
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (dow < 1 || dow > 5) return false;
  return mcx ? m >= 9 * 60 + 5 && m <= 23 * 60 + 55 : m >= 9 * 60 + 20 && m <= 15 * 60 + 30;
}

/**
 * Squeeze alerts (the 5-minute squeeze scan of the old script). A name that newly shows short covering (exit SHORT / PE) or long unwinding
 * (exit LONG / CE) raises one alert, which clears when the signal moves away and can fire again if it returns. It only tells you; it never touches an order.
 */
export class AlertService {
  private list: Alert[] = [];
  private active = new Map<string, Alert>();
  private raisedAt = new Map<string, number>();
  private raisedKind = new Map<string, Alert['kind']>();
  private heldN = new Map<string, number>();
  private seq = 0;
  constructor(private readonly d: AlertDeps) {
    const s = d.store?.get<Saved>('alerts.state');
    if (!s) return;
    this.list = s.list;
    this.seq = s.seq;
    this.active = new Map(s.active);
    this.raisedAt = new Map(s.raisedAt);
    this.raisedKind = new Map(s.raisedKind);
    this.heldN = new Map(s.heldN);
    this.entrySeen = new Set(s.entrySeen);
    this.planState = new Map(s.planState);
  }

  private saved = '';
  private keep(): void {
    if (!this.d.store) return;
    // entry memory is only needed for the day it belongs to (each key starts with its day)
    if (this.entrySeen.size > 300) this.entrySeen = new Set([...this.entrySeen].slice(-200));
    const s: Saved = { list: this.list, seq: this.seq, active: [...this.active], raisedAt: [...this.raisedAt], raisedKind: [...this.raisedKind], heldN: [...this.heldN], entrySeen: [...this.entrySeen], planState: [...this.planState] };
    const text = JSON.stringify(s);
    if (text === this.saved) return;
    this.saved = text;
    try {
      this.d.store.set('alerts.state', s);
    } catch {
      // a failed write only costs a repeat after the next restart
    }
  }

  private names(): { name: string; mcx: boolean }[] {
    const n = this.d.names ?? { nse: ['NIFTY 50', 'NIFTY BANK', 'SENSEX', 'RELIANCE', 'HDFCBANK', 'ICICIBANK'], mcx: ['GOLDM', 'SILVERM'] };
    return [...n.nse.map((name) => ({ name, mcx: false })), ...n.mcx.map((name) => ({ name, mcx: true }))];
  }

  /** one pass over the watched names; a failed read keeps the existing state of that name */
  async tick(): Promise<Alert[]> {
    const now = (this.d.now ?? Date.now)();
    const fresh: Alert[] = [];
    for (const { name, mcx } of this.names()) {
      if (!inWindow(mcx, now)) continue;
      let sig: SqueezeLite['signal'];
      try {
        sig = ((await this.d.squeeze.load({ name, day: this.d.today(mcx) })) as SqueezeLite).signal;
      } catch {
        continue;
      }
      const on = sig.active && (sig.type === 'SHORT_COVERING' || sig.type === 'LONG_UNWINDING');
      const cur = this.active.get(name);
      const holdMs = Math.max(0, this.d.holdMin?.() ?? 0) * 60000;
      const lastAt = this.raisedAt.get(name) ?? 0;
      const within = holdMs > 0 && lastAt > 0 && now - lastAt < holdMs;
      const raise = (a: Alert): void => {
        const n = this.heldN.get(name) ?? 0;
        if (n > 0) a.text += ` (${n} other change${n > 1 ? 's' : ''} on this name ${n > 1 ? 'were' : 'was'} held back in the last ${Math.round(holdMs / 60000)} minutes.)`;
        this.heldN.delete(name);
        this.raisedAt.set(name, now);
        this.raisedKind.set(name, a.kind);
        a.silent = false;
        this.list.push(a);
        fresh.push(a);
        if (this.d.notify) void this.d.notify(`${a.title}\n${a.text}`).catch(() => undefined);
      };
      if (on && (!cur || cur.kind !== sig.type)) {
        if (cur) cur.clearedAt = now;
        const kind = sig.type as Alert['kind'];
        const a: Alert = {
          id: ++this.seq,
          at: now,
          name,
          kind,
          title: kind === 'SHORT_COVERING' ? `SHORT COVERING: ${name}` : `LONG UNWINDING: ${name}`,
          text: kind === 'SHORT_COVERING' ? `Exit your SHORT / PE positions on ${name}: shorts are covering and price is rising fast.` : `Exit your LONG / CE positions on ${name}: longs are unwinding and price is falling fast.`,
          clearedAt: null,
        };
        this.active.set(name, a);
        if (within) {
          // the same name changed again a moment ago: keep the state, hold the alert (counted, and raised later if the state outlasts the hold)
          a.silent = true;
          this.heldN.set(name, (this.heldN.get(name) ?? 0) + 1);
        } else raise(a);
      } else if (on && cur?.silent && !within && this.raisedKind.get(name) !== cur.kind) {
        // the hold is over and the name is still in a state that was never announced
        cur.at = now;
        raise(cur);
      } else if (!on && cur) {
        cur.clearedAt = now;
        this.active.delete(name);
      }
    }
    this.list = this.list.slice(-100);
    this.keep();
    return fresh;
  }

  private entrySeen = new Set<string>();

  /** Probable trade: one alert per name and plan when price comes within 0.15% of the entry zone (the plan, not an order) */
  async entryTick(): Promise<Alert[]> {
    const now = (this.d.now ?? Date.now)();
    if (!this.d.outlook || !this.d.outlookOn?.()) return [];
    const fresh: Alert[] = [];
    const names = this.d.entryNames?.() ?? ['NIFTY 50', 'NIFTY BANK', 'SENSEX'].map((name) => ({ name, mcx: false }));
    for (const { name, mcx } of names) {
      if (!inWindow(mcx, now)) continue;
      try {
        const o = await this.d.outlook(name);
        const p = o?.ok && o.plan ? o.plan : null;
        if (!p || !o?.spot) continue;
        const key = `${this.d.today(mcx)}|${name}|${p.long ? 'L' : 'S'}|${Math.round(p.entryPx)}`;
        const off = Math.abs(o.spot - p.entryPx);
        if (off / o.spot > 0.0015) continue;
        // no entry message for a plan whose first target pays less than the stop risks
        if (p.t1 && Math.abs(p.t1.price - p.entryPx) < Math.abs(p.entryPx - p.stop)) continue;
        // "reached" only when price is at or through the entry (a long comes down to it, a short comes up); before that it is only near
        const reached = (o.spot - p.entryPx) * (p.long ? 1 : -1) <= p.entryPx * 0.0005;
        if (this.entrySeen.has(`${key}|in`) || (!reached && this.entrySeen.has(`${key}|near`))) continue;
        this.entrySeen.add(`${key}|${reached ? 'in' : 'near'}`);
        const a: Alert = { id: ++this.seq, at: now, name, kind: 'ENTRY_ZONE', title: reached ? `ENTRY REACHED: ${name}` : `ENTRY NEAR: ${name}`, text: `Price ${Math.round(o.spot)} ${reached ? 'reached' : `is ${Math.round(off)} points short of`} the ${p.long ? 'LONG' : 'SHORT'} entry ${Math.round(p.entryPx)}${reached ? '' : ' (not reached yet)'} of the Probable trade (stop ${Math.round(p.stop)}${p.t1 ? `, target ${Math.round(p.t1.price)}${p.t2 ? ` / ${Math.round(p.t2.price)}` : ''}` : ''}). This is the plan's level, not an instruction to trade.`, clearedAt: null };
        this.list.push(a);
        fresh.push(a);
        if (this.d.notify) void this.d.notify(`${a.title}
${a.text}`).catch(() => undefined);
      } catch {
        /* a name with no plan is skipped */
      }
    }
    this.keep();
    return fresh;
  }

  private planState = new Map<string, { day: string; key: string; status: 'wait' | 'in' | 'target1' | 'done'; spot: number }>();

  /**
   * Plan events for Telegram: a new or replaced plan, price entering it, target 1, target 2, and the stop. Price is read every pass (about every 30 s), so a
   * touch between two passes is seen at the next one; a message states the price it saw. After a restart a plan already being tracked is picked up
   * silently from where price is now. Messages only; nothing is traded.
   */
  async planTick(): Promise<string[]> {
    if (!this.d.outlook || !this.d.notify || !this.d.planEventsOn?.()) return [];
    const now = (this.d.now ?? Date.now)();
    const sent: string[] = [];
    const n0 = (x: number): string => Math.round(x).toLocaleString('en-IN');
    const hm = new Date(now + IST).toISOString().slice(11, 16);
    const mins = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
    for (const { name, mcx } of this.d.entryNames?.() ?? ['NIFTY 50', 'NIFTY BANK', 'SENSEX'].map((n) => ({ name: n, mcx: false }))) {
      if (!inWindow(mcx, now)) continue;
      try {
        const o = await this.d.outlook(name);
        const p = o?.ok && o.plan ? o.plan : null;
        const spot = o?.spot;
        if (!p || !spot) continue;
        const day = this.d.today(mcx);
        const key = `${p.long ? 'L' : 'S'}|${Math.round(p.entryPx)}|${Math.round(p.stop)}`;
        const dir = p.long ? 1 : -1;
        const nearEntry = Math.abs(spot - p.entryPx) / spot <= 0.0005;
        // a plan marked SKIP is announced once and then not followed
        const poor = !!p.t1 && Math.abs(p.t1.price - p.entryPx) < Math.abs(p.entryPx - p.stop);
        const st = this.planState.get(name);
        const say = (text: string): void => { sent.push(text); void this.d.notify!(text).catch(() => undefined); };
        const side = p.long ? 'LONG' : 'SHORT';
        const levels = [`Entry ${n0(p.entryPx)} · Stop ${n0(p.stop)}`, `Target ${p.t1 ? n0(p.t1.price) : '—'}${p.t2 ? ` / ${n0(p.t2.price)}` : ''}${p.t1 && Math.abs(p.t1.price - p.entryPx) < Math.abs(p.entryPx - p.stop) ? ' · SKIP: target 1 is smaller than the risk' : ''}`];
        if (!st || st.day !== day || st.key !== key) {
          // the first plan of the day is already in the open message; a later or replaced plan is announced
          const replaced = !!st && st.day === day;
          const firstQuiet = !replaced && mins < (mcx ? 9 * 60 + 40 : 9 * 60 + 50);
          this.planState.set(name, { day, key, status: poor ? 'done' : nearEntry ? 'in' : 'wait', spot });
          if (!firstQuiet) {
            say([`${p.long ? '🟢' : '🔴'} ${name} · ${replaced ? 'plan changed to' : 'new plan:'} ${side}`, ...levels, `Price ${n0(spot)} at ${hm}`, ...(replaced ? [`The earlier plan (${st.key.startsWith('L') ? 'LONG' : 'SHORT'} ${st.key.split('|')[1]}) no longer applies.`] : [])].join('\n'));
          }
          continue;
        }
        if (st.status === 'wait' && (nearEntry || (Math.min(st.spot, spot) <= p.entryPx && p.entryPx <= Math.max(st.spot, spot)))) {
          st.status = 'in';
          say([`🎯 ${name} · ${side} plan entered`, `Price ${n0(spot)} at ${hm} reached the entry ${n0(p.entryPx)}`, `Stop ${n0(p.stop)} · ${levels[1]}`].join('\n'));
        } else if (st.status === 'in' || st.status === 'target1') {
          if ((spot - p.stop) * dir <= 0) {
            const afterT1 = st.status === 'target1';
            st.status = 'done';
            say([`❌ ${name} · ${side} plan: stop reached${afterT1 ? ' (after target 1)' : ''}`, `Price ${n0(spot)} at ${hm}, stop was ${n0(p.stop)}`].join('\n'));
          } else if (st.status === 'in' && p.t1 && (spot - p.t1.price) * dir >= 0) {
            st.status = 'target1';
            say([`✅ ${name} · ${side} plan: target 1 reached`, `Price ${n0(spot)} at ${hm}, target ${n0(p.t1.price)}`, ...(p.t2 ? [`Next: target ${n0(p.t2.price)}`] : [])].join('\n'));
          } else if (st.status === 'target1' && p.t2 && (spot - p.t2.price) * dir >= 0) {
            st.status = 'done';
            say([`✅ ${name} · ${side} plan: target 2 reached`, `Price ${n0(spot)} at ${hm}, target ${n0(p.t2.price)}`].join('\n'));
          }
        }
        st.spot = spot;
      } catch {
        /* a name with no plan is skipped */
      }
    }
    this.keep();
    return sent;
  }

  /** an alert raised by another service (stock tracking): added to the list and sent like the others */
  push(x: { name: string; kind: Alert['kind']; title: string; text: string }): Alert {
    const a: Alert = { id: ++this.seq, at: (this.d.now ?? Date.now)(), clearedAt: null, ...x };
    this.list.push(a);
    this.list = this.list.slice(-100);
    this.keep();
    if (this.d.notify) void this.d.notify(`${a.title}
${a.text}`).catch(() => undefined);
    return a;
  }

  /** alerts newer than an id (0 = all kept), newest last */
  since(id = 0): Alert[] {
    return this.list.filter((a) => a.id > id);
  }
}
