import { swingIdeas, type SwingIdea } from '../engine/swing.js';
import type { KeyValueStore } from '../store/fileStore.js';
import type { PositionalState } from './positional.js';

export interface SwingDeps {
  scanner: { get(): PositionalState | null; start(req: { day: string; names: string[]; fresh?: boolean }): PositionalState; cancel(): void };
  /** F&O stocks only: indices and commodities are left to their own pages */
  names: () => string[];
  holidays: () => ReadonlySet<string>;
  ready: () => boolean;
  money: () => { capital: number; riskAmount: number };
  lotSize: (name: string) => number | null;
  store: KeyValueStore;
  /** told once per scanned day, with the picks */
  announce?: (title: string, text: string) => void;
  now?: () => number;
}
export interface SwingView {
  day: string | null;
  want: string;
  running: boolean;
  done: number;
  total: number;
  market: PositionalState['market'] | null;
  ideas: (SwingIdea & { since: string })[];
  /** names that were picks on an earlier scan and no longer qualify */
  dropped: { name: string; side: 'BUY' | 'SELL'; since: string }[];
  money: { capital: number; riskAmount: number };
}
interface Seen { day: string; first: Record<string, string>; picks: Record<string, string>; dropped: { name: string; side: 'BUY' | 'SELL'; since: string }[] }

const IST = 19800000;

export class SwingService {
  private tried = 0;
  constructor(private readonly d: SwingDeps) {}

  private now(): number { return (this.d.now ?? Date.now)(); }

  /** the last day whose daily candle is complete: today after 15:45 on a trading day, else the trading day before */
  lastDay(): string {
    const hol = this.d.holidays();
    const t = new Date(this.now() + IST);
    const trading = (ms: number): boolean => { const x = new Date(ms); return x.getUTCDay() % 6 !== 0 && !hol.has(x.toISOString().slice(0, 10)); };
    let ms = t.getTime();
    if (!(trading(ms) && t.getUTCHours() * 60 + t.getUTCMinutes() >= 15 * 60 + 45)) {
      do ms -= 86400000; while (!trading(ms));
    }
    return new Date(ms).toISOString().slice(0, 10);
  }

  scan(): PositionalState | null {
    const names = this.d.names();
    if (!names.length || !this.d.ready()) return this.d.scanner.get();
    this.tried = this.now();
    return this.d.scanner.start({ day: this.lastDay(), names, fresh: true });
  }
  stop(): void { this.d.scanner.cancel(); }

  /** run every few minutes: starts the day's scan by itself, then records and announces it once */
  tick(): void {
    const st = this.d.scanner.get();
    const want = this.lastDay();
    if (st?.running) return;
    // a scan that stopped with most names unread is tried again after half an hour
    const complete = !!st && st.day === want && st.done >= st.total * 0.9 && st.rows.length >= st.total * 0.5;
    if (!complete) {
      if (this.now() - this.tried >= 30 * 60000) this.scan();
      return;
    }
    const seen = this.d.store.get<Seen>('swing.seen');
    if (seen?.day === st!.day) return;
    const ideas = this.ideas(st!);
    const key = (i: { name: string; side: string }): string => `${i.name}|${i.side}`;
    const first: Record<string, string> = {};
    for (const i of ideas) first[key(i)] = seen?.first[key(i)] ?? st!.day;
    const picks: Record<string, string> = {};
    for (const i of ideas) if (i.pick) picks[key(i)] = first[key(i)]!;
    const still = new Set(ideas.map(key));
    const dropped = Object.entries(seen?.picks ?? {}).filter(([k]) => !still.has(k)).map(([k, since]) => ({ name: k.split('|')[0]!, side: k.split('|')[1] as 'BUY' | 'SELL', since }));
    this.d.store.set<Seen>('swing.seen', { day: st!.day, first, picks, dropped });
    const lines = ideas.filter((i) => i.pick).map((i) => `${i.side} ${i.name}: ${i.action.replace(/^(BUY|SELL) /, '')} · stop ${Math.round(i.stop!)} · target ${Math.round(i.target!)}`);
    if (lines.length || dropped.length) this.d.announce?.(`📅 Swing picks from ${st!.day}`, [...lines, ...dropped.map((x) => `No longer qualifies: ${x.name} (${x.side} since ${x.since})`)].join('\n'));
  }

  private ideas(st: PositionalState): SwingIdea[] {
    return swingIdeas(st.rows, this.d.money(), this.d.lotSize);
  }

  view(): SwingView {
    const st = this.d.scanner.get();
    const seen = this.d.store.get<Seen>('swing.seen');
    return {
      day: st?.day ?? null,
      want: this.lastDay(),
      running: !!st?.running,
      done: st?.done ?? 0,
      total: st?.total ?? 0,
      market: st?.market ?? null,
      ideas: st ? this.ideas(st).map((i) => ({ ...i, since: seen?.first[`${i.name}|${i.side}`] ?? st.day })) : [],
      dropped: seen?.dropped ?? [],
      money: this.d.money(),
    };
  }
}
