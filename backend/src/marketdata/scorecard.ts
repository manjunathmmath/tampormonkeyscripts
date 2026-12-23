import type { Candle } from '../kite/client.js';
import { scoreDay, tally, type SeenPlan, type Tally, type Trade } from '../engine/scorecard.js';

export interface ScorecardDeps {
  recorder: { days(): { day: string }[]; plans(name: string, day: string): SeenPlan[] };
  history: { candles(q: { token: number; interval: '5minute'; from: string; to: string }): Promise<Candle[]> };
  tokens: () => Record<string, number>;
  /** today in IST, and the time now */
  now: () => { day: string; time: string };
  /** the plan rules in force: the date the "Wider minimum stop" setting last changed, and whether it is on */
  rules?: () => { wideStop: boolean; since: string };
  /** the plan warnings raised so far, to see whether acting on them would have helped */
  warnings?: () => { day: string; t: string; name: string; status: string; entry: number; r: number; mine: boolean }[];
}
export interface Warned { day: string; t: string; name: string; status: string; atWarning: number; planEnded: number | null }
export interface ScorecardView { warned?: Warned[]; rules?: { wideStop: boolean; since: string }; days: number; from: string | null; all: Tally; groups: { label: string; tally: Tally }[]; trades: Trade[]; missed: string[] }

const NAMES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];

export class ScorecardService {
  /** days that are over never change */
  private readonly cache = new Map<string, Trade[]>();
  constructor(private readonly d: ScorecardDeps) {}

  async view(): Promise<ScorecardView> {
    const now = this.d.now();
    const days = this.d.recorder.days().map((x) => x.day).filter((x) => x <= now.day).sort();
    const trades: Trade[] = [];
    const missed: string[] = [];
    for (const day of days) {
      const over = day < now.day || now.time >= '15:35';
      for (const name of NAMES) {
        const key = `${day}|${name}`;
        let got = this.cache.get(key);
        if (!got) {
          const seen = this.d.recorder.plans(name, day);
          const token = this.d.tokens()[name];
          if (!seen.length) got = [];
          else {
            const cs = token ? await this.d.history.candles({ token, interval: '5minute', from: day, to: day }).catch(() => []) : [];
            if (!cs.length) { missed.push(`${day} ${name}`); continue; }
            got = scoreDay(day, name, seen, cs.map((c) => ({ t: String(c[0]).slice(11, 16), h: c[2], l: c[3], c: c[4] })), over);
          }
          if (over) this.cache.set(key, got);
        }
        trades.push(...got);
      }
    }
    // weak leans are shown apart: they are not the app's normal call
    const main = trades.filter((t) => !t.forced);
    const group = (label: string, f: (t: Trade) => boolean): { label: string; tally: Tally } => ({ label, tally: tally(main.filter(f)) });
    return {
      rules: this.d.rules?.(),
      // what you would have had by leaving at the warning, beside what the plan did if left alone
      warned: (this.d.warnings?.() ?? []).filter((w) => !w.mine && (w.status === 'GOING AGAINST YOU' || w.status === 'TREND CHANGED' || w.status === 'PROTECT PROFIT')).map((w) => {
        const t = trades.find((x) => x.day === w.day && x.name === w.name && Math.abs(x.entry - w.entry) <= w.entry * 0.0006);
        return { day: w.day, t: w.t, name: w.name, status: w.status, atWarning: w.r, planEnded: t && t.r != null ? t.r : null };
      }),
      days: days.length,
      from: days[0] ?? null,
      all: tally(main),
      groups: [
        ...NAMES.map((n) => group(n, (t) => t.name === n)),
        group('LONG plans', (t) => t.long), group('SHORT plans', (t) => !t.long),
        group('Confidence HIGH', (t) => t.rank === 3), group('Confidence MEDIUM', (t) => t.rank === 2), group('Confidence LOW', (t) => t.rank <= 1),
        { label: 'Weak leans (not in the figures above)', tally: tally(trades.filter((t) => t.forced)) },
      ],
      trades: trades.slice().reverse(),
      missed,
    };
  }
}
