import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agreement, candleRange, followUp, judge, screenRow, shortlist, trendOf, AGREE_ORDER, MAX_PICKS, type Agreement, type Call, type Check, type FollowUp, type ScreenRow, type Trend } from '../engine/report.js';
import { sizeFor } from '../engine/sizing.js';
import type { Candle } from '../kite/client.js';
import type { Ticket } from './insights.js';

type Req = { name: string; day: string; asOf?: string };
export const INDEX_NAMES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
const QUOTE_KEY: Record<string, string> = { 'NIFTY 50': 'NSE:NIFTY 50', 'NIFTY BANK': 'NSE:NIFTY BANK', SENSEX: 'BSE:SENSEX', 'INDIA VIX': 'NSE:INDIA VIX', 'GIFT NIFTY': '291849' };

export type Stage = 'first' | 'shortlist' | 'trade';
const AGREE_TEXT: Record<Agreement, string> = { WITH: 'with the daily trend', NONE: 'no clear daily trend', AGAINST: 'AGAINST the daily trend' };

export interface Quote { last_price: number; volume?: number; ohlc: { open: number; high: number; low: number; close: number } }

export interface ReportDeps {
  dataDir: string;
  stocks: () => string[];
  tokens: () => Record<string, number>;
  quote: (keys: string[]) => Promise<Record<string, unknown>>;
  zones: (day: string) => Record<string, string | undefined>;
  /** start the 9:15 scan of a day when it has not run */
  scan: (day: string) => void;
  history: { candles(q: { token: number; interval: '5minute'; from: string; to: string; asOf?: string }): Promise<Candle[]> };
  consensus: { load(r: Req): Promise<{ outcome: string; agree: number; voting: number; thin: boolean; net: number }> };
  oi: { analyse(r: Req): Promise<{ walls: { resistance: { strike: number }[]; support: { strike: number }[] }; maxPain: { maxPainK: number } | null; pcr: string; oiScore: number }> };
  plan: (r: Req) => Promise<unknown>;
  size: (r: Req) => { budget: number | null; capital: number | null; futures: { multiplier: number } | null; kind: string };
  ticket: (r: Req, p: { long: boolean; entry: number; stop: number; t1: number | null; t2: number | null }) => Promise<Ticket>;
  /** high-impact headlines and today's events */
  news: (day: string) => Promise<{ events: { time: string; title: string }[]; heads: string[] }>;
  expiryToday: (day: string) => string[];
  /** daily-chart views at a past close; `onEach` is called as each name is read */
  positional?: (day: string, names: string[], onEach: (name: string, row: { verdict: string; convictionPct?: number | null; since: { label: string } | null; entry?: number | null; stop?: number | null; target?: number | null } | null) => void) => Promise<void>;
  /** the trading day before a day */
  previousDay?: (day: string) => string;
  /** the trading day shown */
  day: () => string;
  /** is this day a trading day that is running now, and the IST time */
  clock: () => { today: string; time: string };
  background: <T>(fn: () => Promise<T>) => Promise<T>;
  notify: (text: string) => Promise<unknown>;
  /** wait between polls of the 9:15 scan (tests pass an instant one) */
  sleep?: (ms: number) => Promise<void>;
}

export interface Detail {
  name: string;
  isIndex: boolean;
  dir: 1 | -1 | 0;
  call: Call;
  headline: string;
  price: number | null;
  changePct: number | null;
  consensus: { outcome: string; agree: number; voting: number; net: number } | null;
  plan: { long: boolean; entry: number; stop: number; t1: number | null; t2: number | null; rr: number | null } | null;
  walls: { resistance: number[]; support: number[]; maxPain: number | null; pcr: string } | null;
  size: { options: { label: string; lots: number; worst: number; legs: string }[]; futures: number | null; shares: number | null } | null;
  checks: Check[];
  screen: string | null;
  follow?: FollowUp & { at: string };
  trend?: Trend | null;
  agree?: Agreement;
}

export interface Report {
  day: string;
  stages: Partial<Record<Stage, string>>;
  market: {
    indices: { name: string; price: number; changePct: number; zone: string | null }[];
    vix: { value: number; changePct: number } | null;
    gift: { changePct: number } | null;
    advances: number;
    declines: number;
    zones: Record<string, number>;
    events: { time: string; title: string }[];
    headlines: string[];
    expiry: string[];
  } | null;
  rows: (ScreenRow & { trend?: Trend })[];
  /** the close the daily-chart views belong to */
  trendDay?: string;
  indices: Detail[];
  names: Detail[];
  /** the names to look at: passed every check, best first, at most five */
  picks: string[];
  errors: string[];
  followedAt: string | null;
}

export interface ReportState { running: Stage | 'follow' | 'trend' | null; progress: string; report: Report | null }

const empty = (day: string): Report => ({ day, stages: {}, market: null, rows: [], indices: [], names: [], picks: [], errors: [], followedAt: null });
const pct = (a: number, b: number): number => (b ? Math.round(((a - b) / b) * 10000) / 100 : 0);

/** The morning report: first look, screen of every F&O stock, full read of the shortlist, and the follow-up of the picks. It reads only. */
export class ReportService {
  private running: ReportState['running'] = null;
  private progress = '';
  private readonly done = new Set<string>();
  constructor(private readonly d: ReportDeps) {
    mkdirSync(join(d.dataDir, 'reports'), { recursive: true });
  }

  private file(day: string): string {
    return join(this.d.dataDir, 'reports', `${day}.json`);
  }

  load(day: string): Report | null {
    if (!existsSync(this.file(day))) return null;
    try {
      return JSON.parse(readFileSync(this.file(day), 'utf8')) as Report;
    } catch {
      return null;
    }
  }

  private save(r: Report): void {
    const tmp = `${this.file(r.day)}.tmp`;
    writeFileSync(tmp, JSON.stringify(r), 'utf8');
    renameSync(tmp, this.file(r.day));
  }

  state(day = this.d.day()): ReportState {
    return { running: this.running, progress: this.progress, report: this.load(day) };
  }

  private trendFile(day: string): string {
    return join(this.d.dataDir, 'reports', `trend-${day}.json`);
  }

  private readTrends(day: string): Record<string, Trend> {
    try {
      return existsSync(this.trendFile(day)) ? (JSON.parse(readFileSync(this.trendFile(day), 'utf8')) as Record<string, Trend>) : {};
    } catch {
      return {};
    }
  }

  /** the daily-chart view of the names not read yet, as at the close before `day`; kept on disk, so each is read once a day */
  private async trends(day: string, names: string[]): Promise<Record<string, Trend>> {
    if (!this.d.positional || !this.d.previousDay) return {};
    const prev = this.d.previousDay(day);
    const have = this.readTrends(prev);
    const todo = names.filter((n) => !have[n]);
    if (!todo.length) return have;
    let n = 0;
    const keep = (): void => writeFileSync(this.trendFile(prev), JSON.stringify(have), 'utf8');
    await this.d.positional(prev, todo, (name, row) => {
      if (row) have[name] = trendOf(row);
      this.progress = `Daily-chart view ${++n} of ${todo.length}`;
      if (n % 20 === 0) keep();
    }).catch(() => undefined);
    keep();
    return have;
  }

  /** one name's daily-chart view at the close before `day` (for a chart): from disk, else read now */
  async dailyView(day: string, name: string): Promise<{ name: string; asOf: string | null; trend: Trend | null }> {
    if (!this.d.positional || !this.d.previousDay) return { name, asOf: null, trend: null };
    const prev = this.d.previousDay(day);
    const saved = this.readTrends(prev)[name];
    // a view saved without its levels (an earlier version) is read again
    if (saved && saved.entry !== undefined) return { name, asOf: prev, trend: saved };
    const found: Trend[] = [];
    await this.d.positional(prev, [name], (_n, row) => { if (row) found.push(trendOf(row)); });
    const view = found[0];
    if (view) writeFileSync(this.trendFile(prev), JSON.stringify({ ...this.readTrends(prev), [name]: view }), 'utf8');
    return { name, asOf: prev, trend: view ?? saved ?? null };
  }

  /** read the daily-chart views before the open, so the report has them for every stock */
  async prepare(day = this.d.day()): Promise<boolean> {
    if (this.running) return false;
    this.running = 'trend';
    try {
      await this.d.background(async () => void (await this.trends(day, [...INDEX_NAMES, ...this.d.stocks()])));
      return true;
    } finally {
      this.running = null;
      this.progress = '';
    }
  }

  /** the time the data is cut at: now during the session, else the close of the day shown */
  private asOf(day: string): string {
    const c = this.d.clock();
    return day === c.today && c.time >= '09:15' && c.time < '15:30' ? c.time : '15:30';
  }

  private async quotes(names: string[]): Promise<Map<string, Quote>> {
    const out = new Map<string, Quote>();
    for (let i = 0; i < names.length; i += 400) {
      const part = names.slice(i, i + 400);
      const q = await this.d.quote(part.map((n) => QUOTE_KEY[n] ?? `NSE:${n}`));
      for (const n of part) {
        const x = q[QUOTE_KEY[n] ?? `NSE:${n}`] as Quote | undefined;
        if (x?.last_price) out.set(n, x);
      }
    }
    return out;
  }

  private async zonesReady(day: string): Promise<Record<string, string | undefined>> {
    const want = Math.floor(this.d.stocks().length * 0.8);
    const sleep = this.d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let z = this.d.zones(day);
    if (Object.keys(z).length >= want) return z;
    this.d.scan(day);
    for (let i = 0; i < 90 && Object.keys(z).length < want; i++) {
      this.progress = `9:15 scan: ${Object.keys(z).length} of ${this.d.stocks().length}`;
      await sleep(5000);
      z = this.d.zones(day);
    }
    return z;
  }

  /** the market section and the screen of every F&O stock (two quote calls) */
  private async screen(r: Report): Promise<void> {
    const zones = await this.zonesReady(r.day);
    this.progress = 'Reading prices';
    const stocks = this.d.stocks();
    const q = await this.quotes([...INDEX_NAMES, 'INDIA VIX', 'GIFT NIFTY', ...stocks]);
    const nifty = q.get('NIFTY 50');
    if (!nifty) throw new Error('No price for NIFTY 50');
    const niftyPct = pct(nifty.last_price, nifty.ohlc.close);
    r.rows = stocks
      .flatMap((name) => {
        const x = q.get(name);
        return x ? [screenRow({ name, ltp: x.last_price, open: x.ohlc.open, prevClose: x.ohlc.close, volume: x.volume ?? 0, zone: zones[name] ?? null }, niftyPct)] : [];
      })
      .sort((a, b) => b.points - a.points || b.changePct - a.changePct);
    if (this.d.previousDay) {
      r.trendDay = this.d.previousDay(r.day);
      const t = this.readTrends(r.trendDay);
      r.rows = r.rows.map((x) => (t[x.name] ? { ...x, trend: t[x.name] } : x));
    }
    if (r.rows.length < stocks.length * 0.8) r.errors.push(`Only ${r.rows.length} of ${stocks.length} stocks have a price.`);
    const vix = q.get('INDIA VIX');
    const gift = q.get('GIFT NIFTY');
    const news = await this.d.news(r.day).catch(() => ({ events: [], heads: [] }));
    const counts: Record<string, number> = { AST: 0, ASO: 0, 'B/W': 0, BSO: 0, BST: 0 };
    for (const x of r.rows) if (x.zone && x.zone in counts) counts[x.zone]!++;
    r.market = {
      indices: INDEX_NAMES.flatMap((n) => { const x = q.get(n); return x ? [{ name: n, price: x.last_price, changePct: pct(x.last_price, x.ohlc.close), zone: zones[n] ?? null }] : []; }),
      vix: vix ? { value: vix.last_price, changePct: pct(vix.last_price, vix.ohlc.close) } : null,
      gift: gift ? { changePct: pct(gift.last_price, gift.ohlc.close) } : null,
      advances: r.rows.filter((x) => x.changePct > 0).length,
      declines: r.rows.filter((x) => x.changePct < 0).length,
      zones: counts,
      events: news.events,
      headlines: news.heads,
      expiry: this.d.expiryToday(r.day),
    };
  }

  /** everything about one name at the report time; `dir` null = take the direction from its own signals (indices) */
  private async detail(name: string, req: Req, dir: 1 | -1 | null, market: string | null, row: ScreenRow | null): Promise<Detail> {
    const isIndex = INDEX_NAMES.includes(name);
    const cn = await this.d.consensus.load(req).catch(() => null);
    const side: 1 | -1 | 0 = dir ?? (cn?.outcome === 'GO LONG' ? 1 : cn?.outcome === 'GO SHORT' ? -1 : 0);
    const oi = await this.d.oi.analyse(req).catch(() => null);
    const o = (await this.d.plan(req).catch(() => null)) as { ok?: boolean; spot?: number; plan?: { long: boolean; entryPx: number; stop: number; t1: { price: number } | null; t2: { price: number } | null; rr: number | null } | null } | null;
    const p = o?.ok && o.plan ? { long: o.plan.long, entry: o.plan.entryPx, stop: o.plan.stop, t1: o.plan.t1?.price ?? null, t2: o.plan.t2?.price ?? null, rr: o.plan.rr } : null;
    const token = this.d.tokens()[name];
    const candles = token ? await this.d.history.candles({ token, interval: '5minute', from: req.day, to: req.day, asOf: req.asOf }).catch(() => [] as Candle[]) : [];
    const price = o?.spot ?? row?.ltp ?? candles[candles.length - 1]?.[4] ?? null;
    const sz = this.d.size(req);
    let size: Detail['size'] = null;
    let optionsTrade: boolean | null = null;
    let fits: string | null = null;
    if (p && side && p.long === side > 0) {
      const t = await this.d.ticket(req, p).catch(() => null);
      optionsTrade = t ? t.options.some((x) => !!x.estimate) : null;
      const options = (t?.options ?? []).flatMap((x) => (x.lotsAtWorst && x.lotsAtWorst > 0 && typeof x.maxLoss === 'number'
        ? [{ label: x.label, lots: x.lotsAtWorst, worst: x.lotsAtWorst * x.maxLoss, legs: x.legs.map((l) => `${l.side} ${l.strike} ${l.type}`).join(', ') }] : []));
      // futures and shares count only when they also stay within a position the capital can carry (about five times it, intraday)
      const carry = (value: number): boolean => !!sz.capital && value <= sz.capital * 5;
      const f = sz.budget && sz.futures ? sizeFor(sz.budget, p.entry, p.stop, sz.futures.multiplier) : null;
      const s = sz.budget && sz.kind === 'stock' ? sizeFor(sz.budget, p.entry, p.stop, 1) : null;
      const futures = f && f.units > 0 && carry(f.value) ? f.units : null;
      const shares = s && s.units > 0 ? (sz.capital ? Math.min(s.units, Math.floor((sz.capital * 5) / p.entry)) || null : null) : null;
      size = { options, futures, shares };
      fits = options.length ? `${options[0]!.label}: up to ${options[0]!.lots} lot(s), worst loss ₹${Math.round(options[0]!.worst).toLocaleString('en-IN')}.`
        : futures ? `${futures} futures lot(s), if the stop holds.` : shares ? `${shares} shares, if the stop holds.` : null;
    }
    const base: Omit<Detail, 'call' | 'headline' | 'checks'> = {
      name, isIndex, dir: side, price,
      changePct: row?.changePct ?? null,
      consensus: cn ? { outcome: cn.outcome, agree: cn.agree, voting: cn.voting, net: cn.net } : null,
      plan: p,
      walls: oi ? { resistance: oi.walls.resistance.map((w) => w.strike), support: oi.walls.support.map((w) => w.strike), maxPain: oi.maxPain?.maxPainK ?? null, pcr: oi.pcr } : null,
      size,
      screen: row?.why ?? null,
    };
    if (!side) return { ...base, call: 'WAIT', headline: cn ? `No clear direction (${cn.outcome})` : 'The signals could not be read', checks: [] };
    const j = judge({
      dir: side, isIndex, consensus: cn, market: name === 'NIFTY 50' ? cn?.outcome ?? null : market, plan: p, spot: price, candleRange: candleRange(candles),
      turnover: row?.turnover ?? null, optionsTrade, fits, budget: sz.budget,
    });
    return { ...base, call: j.call, headline: j.headline, checks: j.checks };
  }

  private async deep(r: Report): Promise<void> {
    const asOf = this.asOf(r.day);
    r.indices = [];
    let market: string | null = null;
    for (const name of INDEX_NAMES) {
      this.progress = `Reading ${name}`;
      const row = null;
      const x = await this.detail(name, { name, day: r.day, asOf }, null, market, row);
      x.changePct = r.market?.indices.find((i) => i.name === name)?.changePct ?? null;
      if (name === 'NIFTY 50') market = x.consensus?.outcome ?? null;
      r.indices.push(x);
    }
    const list = shortlist(r.rows);
    // the daily view is already on disk for every stock when prepared before the open; otherwise it is read here for the names in the report
    const t = await this.trends(r.day, [...INDEX_NAMES, ...list.map((x) => x.name)]);
    r.rows = r.rows.map((x) => (t[x.name] ? { ...x, trend: t[x.name] } : x));
    const tag = (x: Detail): Detail => ({ ...x, trend: t[x.name] ?? null, agree: agreement(x.dir, t[x.name]) });
    r.indices = r.indices.map(tag);
    r.names = [];
    for (let i = 0; i < list.length; i++) {
      const row = list[i]!;
      this.progress = `Shortlist ${i + 1} of ${list.length}: ${row.name}`;
      try {
        r.names.push(tag(await this.detail(row.name, { name: row.name, day: r.day, asOf }, row.dir as 1 | -1, market, row)));
      } catch (e) {
        r.errors.push(`${row.name}: ${(e as Error).message}`);
      }
      this.save(r);
    }
    const order: Record<Call, number> = { TRADE: 0, WAIT: 1, AVOID: 2 };
    const strength = (d: Detail): number => Math.abs(d.consensus?.net ?? 0) * 10 + Math.min(5, d.plan?.rr ?? 0);
    // same result first, then the names going with their daily trend, then the stronger signals
    r.names.sort((a, b) => order[a.call] - order[b.call] || AGREE_ORDER[a.agree ?? 'NONE'] - AGREE_ORDER[b.agree ?? 'NONE'] || strength(b) - strength(a));
    r.picks = r.names.filter((n) => n.call === 'TRADE').slice(0, MAX_PICKS).map((n) => n.name);
  }

  /** run the report up to a stage; a run already going is left alone */
  async run(stage: Stage, day = this.d.day()): Promise<boolean> {
    if (this.running) return false;
    this.running = stage;
    const r = this.load(day) ?? empty(day);
    try {
      await this.d.background(async () => {
        r.errors = [];
        const at = (): string => this.asOf(day);
        await this.screen(r);
        r.stages.first = r.stages.first ?? at();
        if (stage !== 'first') r.stages.shortlist = at();
        this.save(r);
        if (stage === 'trade') {
          await this.deep(r);
          r.stages.trade = at();
          r.followedAt = null;
          this.save(r);
        }
      });
      if (stage === 'trade') await this.d.notify(this.message(r)).catch(() => undefined);
      return true;
    } catch (e) {
      r.errors.push((e as Error).message);
      this.save(r);
      return false;
    } finally {
      this.running = null;
      this.progress = '';
    }
  }

  /** what happened to the picks and the other names that had a plan */
  async follow(day = this.d.day()): Promise<boolean> {
    const r = this.load(day);
    if (this.running || !r?.stages.trade) return false;
    this.running = 'follow';
    const asOf = this.asOf(day);
    try {
      await this.d.background(async () => {
        for (const x of [...r.indices, ...r.names]) {
          const token = this.d.tokens()[x.name];
          if (!x.plan || !x.dir || !x.price || !token || x.plan.long !== x.dir > 0) continue;
          this.progress = `Following ${x.name}`;
          const c = await this.d.history.candles({ token, interval: '5minute', from: day, to: day, asOf }).catch(() => [] as Candle[]);
          const after = c.filter((k) => String(k[0]).slice(11, 16) >= r.stages.trade!);
          if (after.length) x.follow = { ...followUp({ dir: x.dir, price: x.price, entry: x.plan.entry, stop: x.plan.stop, t1: x.plan.t1 }, after), at: asOf };
        }
        r.followedAt = asOf;
        this.save(r);
      });
      return true;
    } finally {
      this.running = null;
      this.progress = '';
    }
  }

  message(r: Report): string {
    const m = r.market;
    const sign = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
    const lines = [`Morning report ${r.day} (${r.stages.trade ?? r.stages.first})`];
    if (m) {
      lines.push(m.indices.map((i) => `${i.name} ${sign(i.changePct)}`).join(' | '));
      lines.push(`Advances ${m.advances}, declines ${m.declines}${m.vix ? ` | VIX ${m.vix.value.toFixed(2)} (${sign(m.vix.changePct)})` : ''}`);
    }
    for (const i of r.indices) lines.push(`${i.name}: ${i.consensus?.outcome ?? 'no read'} - ${i.call}`);
    const picks = r.picks.map((n) => r.names.find((x) => x.name === n)!).filter(Boolean);
    lines.push('', picks.length ? 'Passed every check:' : 'No stock passed every check. Waiting is a valid result.');
    for (const p of picks) lines.push(`${p.name} ${p.dir > 0 ? 'LONG' : 'SHORT'}: entry ${p.plan!.entry}, stop ${p.plan!.stop}, target ${p.plan!.t1 ?? '-'} (${AGREE_TEXT[p.agree ?? 'NONE']})`);
    lines.push('', 'Rule-based, not tested, not advice. Check results dates and the F&O ban list yourself.');
    return lines.join('\n');
  }

  /** the timetable: 9:21 first look, 9:30 shortlist screen, 9:45 full read, 11:00 and 15:35 follow-up. Runs each once a day, catching up when started late. */
  async tick(): Promise<void> {
    const { today, time } = this.d.clock();
    // before the open: the daily views, once (on a morning when the shown day is still the previous one, today is what is being prepared)
    const weekday = ![0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay());
    if (!this.running && weekday && time >= '08:30' && time < '09:10' && !this.done.has(`${today}|trend`)) {
      this.done.add(`${today}|trend`);
      await this.prepare(today);
      return;
    }
    if (this.running || this.d.day() !== today || time < '09:21' || time > '16:30') return;
    const steps: [string, string, () => Promise<boolean>][] = [
      ['follow-close', '15:35', () => this.follow(today)],
      ['follow-11', '11:00', () => this.follow(today)],
      ['trade', '09:45', () => this.run('trade', today)],
      ['shortlist', '09:30', () => this.run('shortlist', today)],
      ['first', '09:21', () => this.run('first', today)],
    ];
    const have = this.load(today)?.stages ?? {};
    for (const [key, at, go] of steps) {
      if (time < at || this.done.has(`${today}|${key}`)) continue;
      if ((key === 'trade' || key === 'shortlist' || key === 'first') && have[key as Stage]) continue;
      // the full read is not started late in the day: its entries would be stale
      if (key === 'trade' && time > '14:30') continue;
      if (key.startsWith('follow') && !have.trade) continue;
      this.done.add(`${today}|${key}`);
      // a later stage covers the earlier ones
      if (key === 'trade') for (const k of ['first', 'shortlist']) this.done.add(`${today}|${k}`);
      if (key === 'shortlist') this.done.add(`${today}|first`);
      if (key === 'follow-close') this.done.add(`${today}|follow-11`);
      await go();
      return;
    }
  }
}
