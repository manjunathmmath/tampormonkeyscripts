import { futuresEvents, mergeEvents, orderEvents, planStory, priceEvents, signalEvents, stepTimes, type Levels, type Order, type PlanRecord, type Step, type TimelineEvent } from '../engine/timeline.js';
import type { Candle } from '../kite/client.js';
import type { InstrumentBook } from '../instruments/book.js';
import type { StrikeDiffMap, Zone } from '../engine/levels.js';
import { CommodityService, type CommodityDeps } from './commodity.js';
import { ConsensusService } from './consensus.js';
import { FutAccuracyService } from './futAccuracy.js';
import { FuturesService, nearestFuture } from './futures.js';
import { previousDayFor, sliceAsOf, trimCandles, INTERVAL_MINUTES, type CandleQuery } from './history.js';
import { LevelProbService } from './levelProb.js';
import { OiService } from './oi.js';
import { OptionChainService, type ChainDeps, type ChainRequest } from './optionChain.js';
import { OutlookService } from './outlook.js';
import { ScoreService } from './score.js';

export interface TimelineDeps {
  /** the real history: each series is asked once per rebuild */
  history: { candles(q: CandleQuery): Promise<Candle[]> };
  book: () => InstrumentBook | undefined;
  tokens: () => Record<string, number>;
  isMcx: (name: string) => boolean;
  holidays: () => ReadonlySet<string>;
  strikeDiffs: () => StrikeDiffMap;
  scanZone: (day: string, name: string) => Zone | undefined;
  vol: CommodityDeps['vol'];
  anchor?: ChainDeps['anchor'];
  expiryPref?: ChainDeps['expiryPref'];
  /** the user's orders of today (read-only); empty for any other day */
  orders: () => Promise<Record<string, unknown>[]>;
  background: <T>(fn: () => Promise<T>) => Promise<T>;
  /** today's date and the IST time */
  clock: () => { today: string; time: string };
  now?: () => number;
}

export interface TimelineView {
  name: string;
  day: string;
  state: 'building' | 'ready' | 'error';
  done: number;
  total: number;
  /** how long the last build took, in seconds */
  seconds: number | null;
  error?: string;
  /** series asked from the history in the last build */
  fetched: number;
  price: number | null;
  changePct: number | null;
  call: string | null;
  plan: Step['plan'];
  through: string | null;
  events: TimelineEvent[];
  /** each plan of the day and how it ended */
  plans: PlanRecord[];
}

const UNDERLYING: Record<string, string> = { 'NIFTY 50': 'NIFTY', 'NIFTY BANK': 'BANKNIFTY', 'NIFTY FIN SERVICE': 'FINNIFTY', 'NIFTY MID SELECT': 'MIDCPNIFTY' };

/** is a tradingsymbol an instrument on this name: the share itself, or a future or option of it */
export function ordersOf(name: string, day: string, raw: Record<string, unknown>[]): Order[] {
  const u = UNDERLYING[name] ?? name;
  const re = new RegExp(`^${u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d|$)`);
  return raw.flatMap((o) => {
    const symbol = String(o.tradingsymbol ?? '');
    const at = String(o.order_timestamp ?? '');
    if (o.status !== 'COMPLETE' || !re.test(symbol) || at.slice(0, 10) !== day) return [];
    return [{ time: at.slice(11, 16), side: String(o.transaction_type), qty: Number(o.filled_quantity ?? o.quantity), price: Number(o.average_price), symbol }];
  });
}

/** one build's view of history: every series is read whole once and cut here at the asked time, so replaying a day costs no further Kite calls */
function cached(real: TimelineDeps['history']) {
  const memo = new Map<string, Promise<Candle[]>>();
  return {
    size: () => memo.size,
    async candles(q: { token: number; interval: '5minute' | 'day'; from: string; to: string; oi?: boolean; asOf?: string }): Promise<Candle[]> {
      const key = `${q.token}|${q.interval}|${q.oi ? 1 : 0}|${q.from}|${q.to}`;
      let p = memo.get(key);
      if (!p) {
        p = real.candles({ token: q.token, interval: q.interval, from: q.from, to: q.to, oi: q.oi });
        memo.set(key, p);
        p.catch(() => memo.delete(key));
      }
      const all = await p;
      const cut = q.asOf && INTERVAL_MINUTES[q.interval] > 0 ? sliceAsOf(all, q.to, q.asOf, INTERVAL_MINUTES[q.interval]) : all;
      return cut.map((c) => [...c] as Candle);
    },
  };
}

/** the same answer for the same question within one build */
function once<R extends { name: string; day: string; asOf?: string }, T>(fn: (r: R) => Promise<T>): (r: R) => Promise<T> {
  const memo = new Map<string, Promise<T>>();
  return (r) => {
    const key = `${r.name}|${r.day}|${r.asOf ?? ''}|${(r as unknown as { strikesToShow?: number }).strikesToShow ?? ''}`;
    let p = memo.get(key);
    if (!p) {
      p = fn(r);
      memo.set(key, p);
      if (memo.size > 40) memo.delete(memo.keys().next().value as string);
    }
    return p;
  };
}

interface Job { view: TimelineView; builtThrough: string; at: number }

export class TimelineService {
  private readonly jobs = new Map<string, Job>();
  private chain: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;

  constructor(private readonly d: TimelineDeps) {
    this.now = d.now ?? Date.now;
  }

  /** what is known now; starts (or restarts, when the day has moved on) the build in the background */
  view(name: string, day: string, again = false): TimelineView {
    const key = `${name}|${day}`;
    const end = this.lastStep(name, day);
    let job = this.jobs.get(key);
    const stale = job && job.view.state !== 'building' && (again || (job.builtThrough < end && this.now() - job.at > 4 * 60_000));
    if (!job || stale) {
      const view: TimelineView = job
        ? { ...job.view, state: 'building', done: 0, error: undefined }
        : { name, day, state: 'building', done: 0, total: 0, seconds: null, fetched: 0, price: null, changePct: null, call: null, plan: null, through: null, events: [], plans: [] };
      job = { view, builtThrough: end, at: this.now() };
      this.jobs.set(key, job);
      if (this.jobs.size > 30) this.jobs.delete(this.jobs.keys().next().value as string);
      const mine = job;
      // one build at a time, behind whatever the screens are asking for
      this.chain = this.chain.then(() => this.d.background(() => this.build(mine))).catch((e: Error) => {
        mine.view = { ...mine.view, state: 'error', error: e.message };
      });
    }
    return job.view;
  }

  /** wait for the builds started so far (tests) */
  idle(): Promise<unknown> {
    return this.chain;
  }

  private lastStep(name: string, day: string): string {
    const mcx = this.d.isMcx(name);
    const close = mcx ? '23:30' : '15:30';
    const c = this.d.clock();
    if (day !== c.today) return close;
    const m = Math.floor((Number(c.time.slice(0, 2)) * 60 + Number(c.time.slice(3, 5))) / 5) * 5;
    const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    return t < close ? t : close;
  }

  private async build(job: Job): Promise<void> {
    const began = this.now();
    const { name, day } = job.view;
    const book = this.d.book();
    if (!book) throw new Error('Instruments are not loaded yet');
    const mcx = this.d.isMcx(name);
    const history = cached(this.d.history);
    const holidays = this.d.holidays;
    const tokens = this.d.tokens;

    // the app's own reads, on this build's copy of the data
    const chains = new OptionChainService({ history, book: this.d.book, tokens, holidays, anchor: this.d.anchor, expiryPref: this.d.expiryPref });
    const chainOnce = once((r: ChainRequest) => chains.load(r));
    const chainDep = { load: chainOnce };
    const futures = new FuturesService({ history, book: this.d.book, tokens, holidays });
    const futuresDep = { load: once((r: { name: string; day: string; asOf?: string }) => futures.load(r)), series: (r: { name: string; day: string; asOf?: string }) => futures.series(r) };
    const oi = new OiService({ chains: chainDep, history, tokens, holidays });
    const commodity = new CommodityService({ book: this.d.book, history, vol: this.d.vol });
    const score = new ScoreService({ history, commodity: { is: this.d.isMcx, levels: (r) => commodity.levels(r) }, tokens, strikeDiffs: this.d.strikeDiffs, scanZone: this.d.scanZone, futures: futuresDep, oi, holidays });
    const scoreDep = { load: once((r: { name: string; day: string; asOf?: string }) => score.load(r)) };
    const levelProb = new LevelProbService({ score: scoreDep, oi });
    const futAcc = new FutAccuracyService({ futures: futuresDep });
    // order flow cannot be read for a past time, and the curve read is a whole-day figure: both are left out
    const consensus = new ConsensusService({ score: scoreDep, oi, history, tokens, levelProb, futAcc });
    const consDep = { load: once((r: { name: string; day: string; asOf?: string }) => consensus.load(r)) };
    const outlook = new OutlookService({ score: scoreDep, oi, history, tokens, consensus: consDep, holidays });

    const token = tokens()[name] ?? nearestFuture(book, name, day)?.token;
    if (!token) throw new Error(`No price history for ${name}`);
    const raw = trimCandles(await history.candles({ token, interval: '5minute', from: day, to: day }), day, null);
    if (!raw.length) throw new Error(`No candles for ${name} on ${day}`);
    const end = job.builtThrough;
    // finished candles only
    const candles = raw.filter((k) => {
      const t = String(k[0]).slice(11, 16);
      return t < end;
    });
    const first = mcx ? String(raw[0]![0]).slice(11, 16) : '09:15';
    const from = stepTimes(first, '23:55')[1]!;
    // commodities trade 14 hours: every 10 minutes keeps their build in reason
    const times = stepTimes(from, end).filter((_, i, a) => !mcx || i % 2 === 0 || i === a.length - 1);
    job.view = { ...job.view, total: times.length };

    const steps: Step[] = [];
    let levels: Levels | null = null;
    let zone: string | null = null;
    let prevClose: number | null = null;
    let failures = 0;
    for (const t of times) {
      const r = { name, day, asOf: t };
      try {
        const cons = await consDep.load(r);
        const o = (await outlook.plan(r).catch(() => null)) as { ok?: boolean; forced?: boolean; plan?: { long: boolean; entryPx: number; stop: number; t1: { price: number } | null } | null } | null;
        const plan = o?.ok && o.plan && !o.forced ? { long: o.plan.long, entry: o.plan.entryPx, stop: o.plan.stop, t1: o.plan.t1?.price ?? null } : null;
        const tr = cons.score.trend;
        levels = tr?.levels ?? levels;
        zone = cons.score.zone ?? zone;
        prevClose = tr?.prevPrice ?? prevClose;
        const done = candles.filter((k) => String(k[0]).slice(11, 16) < t);
        const k = done[done.length - 1];
        const price = k?.[4] ?? tr?.ltp ?? null;
        const dz = !!cons.deadZoneBand && !cons.deadZoneBand.broken;
        steps.push({ t, price, call: cons.outcome, net: cons.net, agree: cons.agree, voting: cons.voting, deadZone: dz, plan, remark: cons.score.futures?.remark ?? null, ...checks(plan, price, cons.outcome, k, dz) });
        failures = 0;
      } catch (e) {
        // one bad step is skipped; many in a row mean something is wrong with the data or the login
        if (++failures >= 6) throw e;
      }
      job.view = { ...job.view, done: job.view.done + 1 };
      // let the rest of the app be served between steps
      await new Promise((res) => setImmediate(res));
    }

    const today = day === this.d.clock().today;
    const orders = today ? ordersOf(name, day, await this.d.orders().catch(() => [])) : [];
    if (!prevClose) {
      const prevDay = previousDayFor(name, day, holidays());
      prevClose = (await history.candles({ token, interval: 'day', from: prevDay, to: prevDay }).catch(() => [] as Candle[]))[0]?.[4] ?? null;
    }
    const last = steps[steps.length - 1];
    const price = candles[candles.length - 1]?.[4] ?? null;
    const story = planStory(steps, candles);
    job.view = {
      ...job.view,
      state: 'ready',
      plans: story.plans,
      seconds: Math.round((this.now() - began) / 1000),
      fetched: history.size(),
      price,
      changePct: price != null && prevClose ? Math.round(((price - prevClose) / prevClose) * 10000) / 100 : null,
      call: last?.call ?? null,
      plan: last?.plan ?? null,
      through: last?.t ?? null,
      events: mergeEvents(priceEvents(candles, prevClose, mcx ? null : levels, mcx ? null : zone), signalEvents(steps), story.events, futuresEvents(steps), orderEvents(orders, steps)),
    };
  }
}

/** the same five checks the chart shows, without the market-wide guard (too heavy to rebuild) */
function checks(plan: Step['plan'], price: number | null, call: string, k: Candle | undefined, deadZone: boolean): { passed: number | null; failed?: string } {
  if (!plan || price == null) return { passed: null };
  const dir = plan.long ? 1 : -1;
  const edge = plan.entry + dir * Math.abs(plan.entry - plan.stop) * 0.25;
  const risk = (price - plan.stop) * dir;
  const list: [boolean, string][] = [
    [(price - edge) * dir <= 0 && risk > 0, 'not in the entry zone'],
    [plan.t1 != null && risk > 0 && ((plan.t1 - price) * dir) / risk >= 1.5, 'gain under 1.5 × risk'],
    [plan.long ? /LONG/.test(call) : /SHORT/.test(call), 'signals do not agree'],
    [!!k && ((plan.long ? k[3] : k[2]) - edge) * dir <= 0 && (k[4] - k[1]) * dir > 0 && (k[4] - plan.stop) * dir > 0, 'candle has not turned from the zone'],
    [!deadZone, 'inside the dead zone'],
  ];
  return { passed: list.filter((x) => x[0]).length, failed: list.find((x) => !x[0])?.[1] };
}
