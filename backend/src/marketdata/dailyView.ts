import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** the daily-chart (positional) view of a name at the previous close */
export interface Trend { verdict: string; dir: -1 | 0 | 1; conviction: number | null; timing: string | null; entry?: number | null; stop?: number | null; target?: number | null }

export interface ViewRow { verdict: string; convictionPct?: number | null; since: { label: string } | null; entry?: number | null; stop?: number | null; target?: number | null }

export function trendOf(r: ViewRow): Trend {
  const v = r.verdict.toUpperCase();
  const dir = /BUY|LONG/.test(v) ? 1 : /SELL|SHORT/.test(v) ? -1 : 0;
  return { verdict: r.verdict, dir, conviction: r.convictionPct ?? null, timing: r.since?.label ?? null, entry: r.entry ?? null, stop: r.stop ?? null, target: r.target ?? null };
}

export interface DailyViewDeps {
  dataDir: string;
  /** daily-chart views at a past close; `onEach` is called as each name is read */
  positional: (day: string, names: string[], onEach: (name: string, row: ViewRow | null) => void) => Promise<unknown>;
  /** the trading day before a day */
  previousDay: (day: string) => string;
}

/** One name's daily-chart view for a chart: read once for a past close, then kept on disk. */
export class DailyViewService {
  constructor(private readonly d: DailyViewDeps) {
    mkdirSync(join(d.dataDir, 'daily-views'), { recursive: true });
  }

  private file(day: string): string {
    return join(this.d.dataDir, 'daily-views', `${day}.json`);
  }

  private saved(day: string): Record<string, Trend> {
    try {
      return existsSync(this.file(day)) ? (JSON.parse(readFileSync(this.file(day), 'utf8')) as Record<string, Trend>) : {};
    } catch {
      return {};
    }
  }

  async view(day: string, name: string): Promise<{ name: string; asOf: string; trend: Trend | null }> {
    const prev = this.d.previousDay(day);
    const have = this.saved(prev)[name];
    if (have) return { name, asOf: prev, trend: have };
    const found: Trend[] = [];
    await this.d.positional(prev, [name], (_n, row) => { if (row) found.push(trendOf(row)); });
    const view = found[0] ?? null;
    // the file is read again: another name may have been saved while this one was read
    if (view) writeFileSync(this.file(prev), JSON.stringify({ ...this.saved(prev), [name]: view }), 'utf8');
    return { name, asOf: prev, trend: view };
  }
}
