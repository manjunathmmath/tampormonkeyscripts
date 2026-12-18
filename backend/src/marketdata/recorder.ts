import type { Mark } from '../engine/reaction.js';
import type { SeenPlan } from '../engine/scorecard.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { KeyValueStore } from '../store/fileStore.js';

/** bump when a field is renamed or removed (fields are added, never renamed) */
export const SCHEMA = 1;
/** NSE slots recorded: 09:20, 09:25 ... 15:30 */
export const EXPECTED_SLOTS = 75;
/** MCX slots recorded: 09:05, 09:10 ... 23:55 (the first 5-minute candle closes at 09:05) */
export const MCX_EXPECTED_SLOTS = 179;

export type Part = () => Promise<unknown>;
export interface Entity {
  kind: 'index' | 'stock' | 'market';
  name: string;
  parts: Record<string, Part>;
}
export interface RecorderDeps {
  dir: string;
  version: string;
  store: KeyValueStore;
  /** open = NSE trading on the real, shown day (a replay or a pinned day never records) */
  clock: () => { open: boolean; day: string; time: string; nowMs: number };
  entities: (day: string) => Entity[];
  log?: { info(o: object, m: string): void; warn(o: object, m: string): void };
  /** the recording window in minutes after midnight, both ends included (default: the NSE one) */
  window?: [number, number];
  /** slots expected in a day (default 75) */
  expected?: number;
  /** the settings key holding the on / off switch (default recorder.on) */
  switchKey?: string;
  partTimeoutMs?: number;
  concurrency?: number;
}
export interface DayInfo { day: string; bytes: number; lines: number; slots: number; first: string | null; last: string | null; missing: number }
export interface Status {
  enabled: boolean;
  running: boolean;
  today: DayInfo | null;
  expected: number;
  last: { slot: string; day: string; ms: number; entities: number; failedParts: number; at: string } | null;
  lastError: string | null;
  days: DayInfo[];
  totalBytes: number;
}

const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const hmToMin = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const pad = (n: number): string => String(n).padStart(2, '0');
export const slotOf = (time: string): string => { const m = hmToMin(time); const s = m - (m % 5); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
export const inWindow = (slot: string): boolean => hmToMin(slot) >= 9 * 60 + 20 && hmToMin(slot) <= 15 * 60 + 30;

/** A value that cannot be saved as JSON text (cycles, bigint) is dropped rather than breaking the slot. */
function safe(v: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(v ?? null));
  } catch {
    return null;
  }
}
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error(`timed out after ${Math.round(ms / 1000)} s`)), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

/**
 * Saves what the app reads at the end of every 5-minute slot while NSE trades: one JSON line per index, per weighted stock and one for the market, appended to
 * data/ai/<day>.jsonl. It only reads the services' own cached results (no extra market-data calls of its own), never blocks a page, and a part that fails is
 * listed in the row's `errors` and left out. A slot is saved once. These rows are the training data for a later model; nothing here changes a score or a call.
 */
export class Recorder {
  private running = false;
  private last: Status['last'] = null;
  private lastError: string | null = null;
  private readonly tries = new Map<string, number>();
  private readonly cache = new Map<string, { size: number; info: DayInfo }>();
  constructor(private readonly d: RecorderDeps) {
    mkdirSync(d.dir, { recursive: true });
  }

  private get expected(): number {
    return this.d.expected ?? EXPECTED_SLOTS;
  }
  /** whether a slot lies inside this recorder's window */
  inWin(slot: string): boolean {
    const [a, b] = this.d.window ?? [9 * 60 + 20, 15 * 60 + 30];
    return hmToMin(slot) >= a && hmToMin(slot) <= b;
  }
  enabled(): boolean {
    return this.d.store.get<boolean>(this.d.switchKey ?? 'recorder.on') !== false;
  }
  setEnabled(on: boolean): void {
    this.d.store.set(this.d.switchKey ?? 'recorder.on', on);
  }
  private file(day: string): string {
    return join(this.d.dir, `${day}.jsonl`);
  }

  /** the slot times already saved for a day (rows of kind market) */
  private info(day: string): DayInfo {
    const f = this.file(day);
    if (!existsSync(f)) return { day, bytes: 0, lines: 0, slots: 0, first: null, last: null, missing: 0 };
    const size = statSync(f).size;
    const hit = this.cache.get(day);
    if (hit && hit.size === size) return hit.info;
    const slots = new Set<string>();
    let lines = 0;
    for (const ln of readFileSync(f, 'utf8').split('\n')) {
      if (!ln) continue;
      lines++;
      const m = /"kind":"market".*?"t":"(\d\d:\d\d)"|"t":"(\d\d:\d\d)".*?"kind":"market"/.exec(ln.slice(0, 200));
      const t = m?.[1] ?? m?.[2];
      if (t) slots.add(t);
    }
    const sorted = [...slots].sort();
    const info: DayInfo = { day, bytes: size, lines, slots: slots.size, first: sorted[0] ?? null, last: sorted[sorted.length - 1] ?? null, missing: Math.max(0, this.expected - slots.size) };
    this.cache.set(day, { size, info });
    return info;
  }
  private slotsOf(day: string): Set<string> {
    const f = this.file(day);
    const out = new Set<string>();
    if (!existsSync(f)) return out;
    for (const ln of readFileSync(f, 'utf8').split('\n')) {
      if (!ln.includes('"kind":"market"')) continue;
      const m = /"t":"(\d\d:\d\d)"/.exec(ln);
      if (m) out.add(m[1]!);
    }
    return out;
  }

  /** called every 20 seconds: saves the slot that has just closed, once */
  async tick(): Promise<void> {
    if (!this.enabled() || this.running) return;
    const c = this.d.clock();
    if (!c.open) return;
    const slot = slotOf(c.time);
    // the candle needs a few seconds to settle after the boundary
    const secs = Math.floor((c.nowMs + 19800000) / 1000) % 300;
    if (!this.inWin(slot) || secs < 6) return;
    if (this.slotsOf(c.day).has(slot)) return;
    const key = `${c.day}|${slot}`;
    if ((this.tries.get(key) ?? 0) >= 3) return;
    this.tries.set(key, (this.tries.get(key) ?? 0) + 1);
    await this.record(c.day, slot);
  }

  /** read everything and save one slot now (also used by the Record now button) */
  async record(day: string, slot: string): Promise<{ saved: boolean; entities: number; failedParts: number; ms: number }> {
    // a slot is saved once, whether the tick or the button asks for it
    if (this.running || this.slotsOf(day).has(slot)) return { saved: false, entities: 0, failedParts: 0, ms: 0 };
    this.running = true;
    const t0 = Date.now();
    let failedParts = 0;
    let okParts = 0;
    try {
      const ents = this.d.entities(day);
      const rows: string[] = new Array(ents.length);
      const per = this.d.partTimeoutMs ?? 90_000;
      let i = 0;
      await Promise.all(
        Array.from({ length: Math.min(this.d.concurrency ?? 3, ents.length) }, async () => {
          while (i < ents.length) {
            const k = i++;
            const e = ents[k]!;
            const row: Record<string, unknown> = { v: SCHEMA, kind: e.kind, name: e.name, day, t: slot, at: new Date().toISOString(), app: this.d.version };
            const errors: string[] = [];
            await Promise.all(
              Object.entries(e.parts).map(async ([key, fn]) => {
                try {
                  row[key] = safe(await withTimeout(fn(), per));
                  okParts++;
                } catch (err) {
                  failedParts++;
                  errors.push(`${key}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 160));
                }
              }),
            );
            if (errors.length) row.errors = errors;
            rows[k] = JSON.stringify(row);
          }
        }),
      );
      if (!okParts) throw new Error('nothing could be read');
      appendFileSync(this.file(day), rows.join('\n') + '\n', 'utf8');
      const ms = Date.now() - t0;
      this.last = { slot, day, ms, entities: ents.length, failedParts, at: new Date().toISOString() };
      this.lastError = null;
      this.d.log?.info({ slot, ms, entities: ents.length, failedParts }, 'recorder: slot saved');
      return { saved: true, entities: ents.length, failedParts, ms };
    } catch (e) {
      this.lastError = `${slot}: ${e instanceof Error ? e.message : String(e)}`;
      this.d.log?.warn({ slot, err: { message: this.lastError } }, 'recorder: slot not saved');
      return { saved: false, entities: 0, failedParts, ms: Date.now() - t0 };
    } finally {
      this.running = false;
    }
  }

  days(): DayInfo[] {
    if (!existsSync(this.d.dir)) return [];
    return readdirSync(this.d.dir).map((f) => DAY_FILE.exec(f)?.[1]).filter((x): x is string => !!x).sort().reverse().map((d) => this.info(d));
  }
  status(): Status {
    const c = this.d.clock();
    const days = this.days();
    return { enabled: this.enabled(), running: this.running, today: days.find((x) => x.day === c.day) ?? null, expected: this.expected, last: this.last, lastError: this.lastError, days, totalBytes: days.reduce((s, x) => s + x.bytes, 0) };
  }
  /** the day's file as text, or null when there is none */
  read(day: string): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !existsSync(this.file(day))) return null;
    return readFileSync(this.file(day), 'utf8');
  }
  /** the probable-trade plan saved for an index at each slot of a day */
  plans(name: string, day: string): SeenPlan[] {
    const out: SeenPlan[] = [];
    for (const line of (this.read(day) ?? '').split('\n')) {
      if (!line.includes(`"name":"${name}"`)) continue;
      try {
        const r = JSON.parse(line) as { t: string; plan?: { rank?: number; forced?: boolean; plan?: { long: boolean; entryPx: number; stop: number; t1?: { price: number } | null; atLevel?: boolean; held?: { since?: number } | null } | null } };
        const p = r.plan?.plan;
        if (p) out.push({ t: r.t, long: p.long, forced: !!r.plan?.forced, rank: r.plan?.rank ?? 1, entry: p.entryPx, stop: p.stop, t1: p.t1?.price ?? null, atLevel: !!p.atLevel, since: p.held?.since ?? null });
      } catch {
        /* an unreadable line is skipped */
      }
    }
    return out;
  }

  private readonly marksCache = new Map<string, Mark[]>();
  /** the call wall, put wall and max pain saved for an index on each day before `before` (past days never change, so each is read once) */
  marks(name: string, before: string): { day: string; marks: Mark[] }[] {
    return this.days().map((x) => x.day).filter((d) => d < before).map((day) => {
      let marks = this.marksCache.get(`${day}|${name}`);
      if (!marks) {
        marks = [];
        for (const line of (this.read(day) ?? '').split('\n')) {
          if (!line.includes(`"name":"${name}"`)) continue;
          try {
            const r = JSON.parse(line) as { t: string; oi?: { walls?: { resistance?: { strike: number }[]; support?: { strike: number }[] }; maxPain?: { maxPainK?: number } | null } };
            marks.push({ t: r.t, res: r.oi?.walls?.resistance?.[0]?.strike, sup: r.oi?.walls?.support?.[0]?.strike, pain: r.oi?.maxPain?.maxPainK });
          } catch {
            /* an unreadable line is skipped */
          }
        }
        this.marksCache.set(`${day}|${name}`, marks);
      }
      return { day, marks };
    });
  }

  /** the rows of the newest saved slot of a day (for a quick look) */
  latest(day: string): unknown[] {
    const t = this.read(day);
    if (!t) return [];
    const rows = t.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) as { t: string }; } catch { return null; } }).filter((x): x is { t: string } => !!x);
    const last = rows.map((r) => r.t).sort().pop();
    return rows.filter((r) => r.t === last);
  }
}

function flat(o: unknown, prefix: string, out: Record<string, string | number | boolean>, depth: number): void {
  if (o == null) return;
  if (typeof o === 'number' || typeof o === 'boolean') { out[prefix] = o; return; }
  if (typeof o === 'string') { out[prefix] = o; return; }
  if (Array.isArray(o)) {
    // short lists of plain values are kept as one cell; lists of objects (chains, rows) stay in the JSON file only
    if (o.length <= 8 && o.every((x) => x == null || typeof x !== 'object')) out[prefix] = o.join('|');
    return;
  }
  if (depth > 5) return;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) flat(v, prefix ? `${prefix}.${k}` : k, out, depth + 1);
}

/** One flat table of the day: a column per number or word in each row (lists of objects such as the option chain are left in the JSON file). */
export function toCsv(text: string): string {
  const rows: Record<string, string | number | boolean>[] = [];
  for (const ln of text.split('\n')) {
    if (!ln) continue;
    try {
      const r: Record<string, string | number | boolean> = {};
      flat(JSON.parse(ln), '', r, 0);
      rows.push(r);
    } catch {
      /* a damaged line is skipped */
    }
  }
  const lead = ['day', 't', 'kind', 'name'];
  const cols = [...lead, ...[...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !lead.includes(k)).sort()];
  const cell = (v: unknown): string => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}
