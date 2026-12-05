/**
 * Sentiment: how an instrument is leaning, from plain facts that each point up, down or neither. Every fact counts the same; nothing is weighted or tuned.
 * It describes the present and is not a forecast.
 */
export interface Factor { label: string; dir: -1 | 0 | 1; text: string }
export type Mood = 'Strongly bullish' | 'Bullish' | 'Neutral' | 'Bearish' | 'Strongly bearish' | 'Not enough data';
export interface Reading { mood: Mood; tone: 'up' | 'dn' | 'flat'; up: number; down: number; total: number; factors: Factor[] }

export const MIN_FACTORS = 3;

export function read(factors: Factor[]): Reading {
  const up = factors.filter((f) => f.dir > 0).length;
  const down = factors.filter((f) => f.dir < 0).length;
  const total = factors.length;
  const net = total ? (up - down) / total : 0;
  const mood: Mood = total < MIN_FACTORS ? 'Not enough data' : net >= 0.6 ? 'Strongly bullish' : net >= 0.25 ? 'Bullish' : net <= -0.6 ? 'Strongly bearish' : net <= -0.25 ? 'Bearish' : 'Neutral';
  return { mood, tone: /bullish/i.test(mood) ? 'up' : /bearish/i.test(mood) ? 'dn' : 'flat', up, down, total, factors };
}

const pct = (a: number, b: number): number => ((a - b) / b) * 100;
const sg = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
/** up or down only beyond the band, so a flat figure counts as neither */
const side = (v: number, band: number): -1 | 0 | 1 => (v > band ? 1 : v < -band ? -1 : 0);

export interface TodayIn {
  price: number | null;
  prevClose: number | null;
  /** today's 5-minute candles as [high, low, close] with the day's open */
  open: number | null;
  candles: [number, number, number][];
  /** consensus net, -1 to +1 */
  net: number | null;
  call: string;
  futuresDir: number | null;
  futuresWord: string;
  zone: string | null;
  /** stocks up and down against their previous close (indices only) */
  breadth?: { up: number; down: number } | null;
  /** the stock's change minus NIFTY 50's (stocks only) */
  versusNifty?: number | null;
}

export function today(i: TodayIn): Reading {
  const f: Factor[] = [];
  if (i.price != null && i.prevClose) {
    const c = pct(i.price, i.prevClose);
    f.push({ label: 'Against yesterday', dir: side(c, 0.15), text: sg(c) });
  }
  if (i.price != null && i.open) {
    const c = pct(i.price, i.open);
    f.push({ label: 'Since the open', dir: side(c, 0.15), text: sg(c) });
  }
  if (i.price != null && i.candles.length >= 3) {
    const avg = i.candles.reduce((a, [h, l, c]) => a + (h + l + c) / 3, 0) / i.candles.length;
    const c = pct(i.price, avg);
    f.push({ label: "Against the day's average price", dir: side(c, 0.05), text: c > 0.05 ? 'above it' : c < -0.05 ? 'below it' : 'at it' });
  }
  if (i.net != null) f.push({ label: 'Signal call', dir: side(i.net, 0.2), text: i.call });
  if (i.futuresDir != null) f.push({ label: 'Futures', dir: side(i.futuresDir, 0), text: i.futuresWord });
  if (i.zone) f.push({ label: 'First candle zone', dir: /^A/.test(i.zone) ? 1 : i.zone === 'B/W' ? 0 : -1, text: i.zone });
  if (i.breadth && i.breadth.up + i.breadth.down > 0) {
    const share = (i.breadth.up / (i.breadth.up + i.breadth.down)) * 100;
    f.push({ label: 'Stocks up against down', dir: share >= 55 ? 1 : share <= 45 ? -1 : 0, text: `${i.breadth.up} up, ${i.breadth.down} down` });
  }
  if (i.versusNifty != null) f.push({ label: 'Strength against NIFTY', dir: side(i.versusNifty, 0.5), text: sg(i.versusNifty) });
  return read(f);
}

export interface SwingIn {
  price: number | null;
  /** daily closes before the day shown, oldest first */
  closes: number[];
  /** the daily-chart (positional) view */
  view: { dir: number; verdict: string } | null;
}

export function swing(i: SwingIn): Reading {
  const f: Factor[] = [];
  const price = i.price ?? i.closes[i.closes.length - 1] ?? null;
  if (price != null) {
    for (const [n, band] of [[5, 1], [20, 3]] as const) {
      const from = i.closes[i.closes.length - n];
      if (from) {
        const c = pct(price, from);
        f.push({ label: `Last ${n} sessions`, dir: side(c, band), text: sg(c) });
      }
    }
    for (const n of [20, 50]) {
      if (i.closes.length < n) continue;
      const avg = i.closes.slice(-n).reduce((a, b) => a + b, 0) / n;
      const c = pct(price, avg);
      f.push({ label: `Against the ${n}-day average`, dir: side(c, 0.5), text: `${c >= 0 ? 'above' : 'below'} by ${Math.abs(c).toFixed(1)}%` });
    }
  }
  if (i.view) f.push({ label: 'Daily chart view', dir: side(i.view.dir, 0), text: i.view.verdict.replace(/\s*\(.*\)\s*/, '') });
  return read(f);
}

/** one sentence on the two readings together */
export function summary(now: Reading, days: Reading): string {
  if (now.mood === 'Not enough data' || days.mood === 'Not enough data') return 'Not enough data to compare the two views.';
  if (now.tone === days.tone) {
    return now.tone === 'flat' ? 'No clear lean either way, today or over recent weeks.' : `Today and the recent weeks both lean ${now.tone === 'up' ? 'up' : 'down'}.`;
  }
  if (now.tone === 'flat') return `Recent weeks lean ${days.tone === 'up' ? 'up' : 'down'}, but today is undecided.`;
  if (days.tone === 'flat') return `Today leans ${now.tone === 'up' ? 'up' : 'down'} inside an undecided few weeks.`;
  return `The two disagree: today leans ${now.tone === 'up' ? 'up' : 'down'}, the recent weeks lean ${days.tone === 'up' ? 'up' : 'down'}.`;
}

export interface Day { high: number; low: number; close: number }
export interface NoteIn {
  now: Reading;
  days: Reading;
  price: number | null;
  call: string;
  /** the daily candles before the day shown, oldest first */
  past: Day[];
  todayHigh: number | null;
  todayLow: number | null;
  dayAverage: number | null;
  support: number | null;
  resistance: number | null;
}
export interface Note { kind: 'warn' | 'level' | 'info'; text: string }

const px = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(n) < 1000 ? 2 : 0 });

/** what a careful reader would point out beside the two readings. Observations from rules; none of them predicts. */
export function notes(i: NoteIn): Note[] {
  const out: Note[] = [];
  const warn = (text: string): void => void out.push({ kind: 'warn', text });
  if (i.price == null) return out;
  if (i.now.tone === 'up' && i.call && !/LONG/.test(i.call)) warn(`Today leans up but the signal call is ${i.call}: the signals do not confirm it.`);
  if (i.now.tone === 'dn' && i.call && !/SHORT/.test(i.call)) warn(`Today leans down but the signal call is ${i.call}: the signals do not confirm it.`);
  const last = i.past.slice(-14);
  const usual = last.length >= 5 ? last.reduce((a, d) => a + (d.high - d.low), 0) / last.length : null;
  if (usual && usual > 0) {
    if (i.todayHigh != null && i.todayLow != null) {
      const used = (i.todayHigh - i.todayLow) / usual;
      if (used >= 1.2) warn(`Today has already covered ${used.toFixed(1)} times a usual day's range: late to chase.`);
      else if (used <= 0.5) out.push({ kind: 'info', text: `A quiet day so far: ${Math.round(used * 100)}% of a usual day's range.` });
    }
    const twenty = i.past.slice(-20);
    if (twenty.length === 20) {
      const avg = twenty.reduce((a, d) => a + d.close, 0) / 20;
      const away = (i.price - avg) / usual;
      if (Math.abs(away) >= 3) warn(`Stretched: ${Math.abs(away).toFixed(1)} usual days' ranges ${away > 0 ? 'above' : 'below'} its 20-day average.`);
    }
    const near = usual * 0.25;
    if (i.resistance != null && i.resistance - i.price >= 0 && i.resistance - i.price <= near) warn(`Just under resistance ${px(i.resistance)}.`);
    if (i.support != null && i.price - i.support >= 0 && i.price - i.support <= near) warn(`Just above support ${px(i.support)}.`);
  }
  const yesterday = i.past[i.past.length - 1];
  if (yesterday) {
    if (i.price > yesterday.high) out.push({ kind: 'info', text: `Above the previous day's high ${px(yesterday.high)}.` });
    else if (i.price < yesterday.low) out.push({ kind: 'info', text: `Below the previous day's low ${px(yesterday.low)}.` });
  }
  const upper = [i.resistance, yesterday?.high, i.dayAverage].filter((v): v is number => v != null && v > i.price!);
  const lower = [i.support, yesterday?.low, i.dayAverage].filter((v): v is number => v != null && v < i.price!);
  const parts: string[] = [];
  if (upper.length) parts.push(`stronger above ${px(Math.min(...upper))}`);
  if (lower.length) parts.push(`weaker below ${px(Math.max(...lower))}`);
  if (parts.length) out.push({ kind: 'level', text: `What would change it: ${parts.join(', ')}.` });
  return out;
}

/** the three indices (or the commodities) said in one line */
export function overall(list: { name: string; now: Reading }[]): { tone: 'up' | 'dn' | 'flat'; text: string } {
  const known = list.filter((x) => x.now.mood !== 'Not enough data');
  if (!known.length) return { tone: 'flat', text: 'Reading…' };
  const names = (t: Reading['tone']): string => known.filter((x) => x.now.tone === t).map((x) => x.name).join(', ');
  const up = known.filter((x) => x.now.tone === 'up').length;
  const dn = known.filter((x) => x.now.tone === 'dn').length;
  if (up === known.length) return { tone: 'up', text: `All ${known.length} lean up today.` };
  if (dn === known.length) return { tone: 'dn', text: `All ${known.length} lean down today.` };
  if (up && dn) return { tone: 'flat', text: `Mixed: up in ${names('up')}; down in ${names('dn')}.` };
  if (up) return { tone: 'up', text: `${names('up')} lean up; ${names('flat')} undecided.` };
  if (dn) return { tone: 'dn', text: `${names('dn')} lean down; ${names('flat')} undecided.` };
  return { tone: 'flat', text: 'All undecided today.' };
}
