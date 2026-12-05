import { useEffect, useState } from 'react';
import { api, universe } from '../api';
import { InstrumentPicker } from '../components/InstrumentPicker';
import { Icon } from '../components/Icon';
import { Info } from '../components/Info';
import { dayFor, nf, nfi, signed, tone } from '../lib/format';

interface Ev { t: string; group: 'price' | 'signals' | 'plan' | 'futures' | 'orders'; tone: 'up' | 'dn' | 'flat'; title: string; detail?: string; borderline?: boolean }
interface View {
  name: string; day: string; state: 'building' | 'ready' | 'error'; done: number; total: number; seconds: number | null; error?: string; fetched: number;
  price: number | null; changePct: number | null; call: string | null; plan: { long: boolean; entry: number; stop: number; t1: number | null } | null; through: string | null; events: Ev[];
}

const GROUPS = [['price', 'Price'], ['signals', 'Signals'], ['plan', 'Plan'], ['futures', 'Futures'], ['orders', 'Your orders']] as const;
const QUICK = ['NIFTY 50', 'NIFTY BANK', 'SENSEX', 'GOLDM', 'SILVERM', 'CRUDEOILM', 'NATGASMINI'];
const px = (n: number): string => (Math.abs(n) < 1000 ? nf(n) : nfi(Math.round(n)));

/** One instrument's day as a list of what changed, rebuilt from the day's data when you open it. */
export function Timeline({ name, go }: { name: string | null; go: (p: string) => void }) {
  const sym = name ?? 'NIFTY 50';
  const [dayPick, setDayPick] = useState('');
  const day = dayPick || dayFor(sym);
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [run, setRun] = useState({ n: 0, again: false });
  const [names, setNames] = useState<string[]>(QUICK);

  useEffect(() => {
    universe().then((u) => setNames([...new Set([...QUICK, ...Object.keys(u.names).sort()])])).catch(() => undefined);
  }, []);

  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    let again = run.again;
    const load = (): void => {
      api<View>(`/insight/timeline?name=${encodeURIComponent(sym)}&day=${day}${again ? '&again=1' : ''}`).then((r) => {
        if (!live) return;
        setV(r);
        setErr(null);
        // while it builds, ask often; afterwards the day is looked at again every five minutes
        timer = window.setTimeout(load, r.state === 'building' ? 2000 : 300000);
      }).catch((e: Error) => {
        if (!live) return;
        setErr(e.message);
        timer = window.setTimeout(load, 10000);
      });
      again = false;
    };
    load();
    return () => {
      live = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [sym, day, run]);

  const shown = v && v.name === sym && v.day === day ? v : null;
  const events = (shown?.events ?? []).filter((e) => !off.includes(e.group));
  return (
    <div className="page tl-page">
      <header className="page-head">
        <h1>Timeline <Info text="What changed through the day for one instrument, newest first. It is rebuilt from the day's data when you open it: it is what the app's rules say on that data now, not a recording of what a screen showed. Order flow, the curve read and the market-wide guard are left out. Lines marked borderline are close to the cut-off. Your orders appear for today only." /></h1>
        <div className="tl-pick">
          <InstrumentPicker value={sym} options={names} quick={QUICK} onChange={(n) => go(`timeline/${encodeURIComponent(n)}`)} />
          <input type="date" value={day} onChange={(e) => setDayPick(e.target.value)} aria-label="Day" />
          <button className="btn" onClick={() => setRun((r) => ({ n: r.n + 1, again: true }))} disabled={shown?.state === 'building'}><Icon name="refresh" size={15} /> Rebuild</button>
          <button className="btn" onClick={() => go(`chart/${encodeURIComponent(sym)}`)}><Icon name="chart" size={15} /> Chart</button>
        </div>
      </header>

      {err && <p className="banner err">{err}</p>}
      {shown && shown.price != null && (
        <section className="card tl-top num">
          <b>{sym}</b>
          <span>{px(shown.price)} {shown.changePct != null && <i className={tone(shown.changePct)}>{signed(shown.changePct)}%</i>}</span>
          {shown.call && <span className={`call ${/LONG/.test(shown.call) ? 'up' : /SHORT/.test(shown.call) ? 'dn' : 'flat'}`}>{shown.call}</span>}
          <span>{shown.plan ? `Plan ${shown.plan.long ? 'LONG' : 'SHORT'}: entry ${px(shown.plan.entry)}, stop ${px(shown.plan.stop)}${shown.plan.t1 != null ? `, T1 ${px(shown.plan.t1)}` : ''}` : 'No plan now'}</span>
          <small className="muted">through {shown.through ?? '—'}</small>
        </section>
      )}
      {shown?.state === 'building' && (
        <p className="tl-progress" role="status">
          Rebuilding the day{shown.total ? `: ${shown.done} of ${shown.total} time steps` : ': reading the data'}…
          <i style={{ width: `${shown.total ? (shown.done / shown.total) * 100 : 3}%` }} />
        </p>
      )}
      {shown?.state === 'error' && <p className="banner err">Could not rebuild: {shown.error}</p>}

      <div className="tl-filters">
        {GROUPS.map(([k, l]) => <button key={k} className={`chip${off.includes(k) ? '' : ' on'}`} aria-pressed={!off.includes(k)} onClick={() => setOff(off.includes(k) ? off.filter((x) => x !== k) : [...off, k])}>{l}</button>)}
      </div>
      {!shown && !err && <p className="muted state-note is-loading">Reading…</p>}
      {shown?.state === 'ready' && !events.length && <p className="muted state-note">Nothing to show with these filters.</p>}
      <ol className="tl-list">
        {events.map((e, i) => (
          <li key={`${e.t}${e.title}${i}`} className={`${e.tone} g-${e.group}`}>
            <time className="num">{e.t}</time>
            <div>
              <b>{e.title}</b>{e.borderline && <span className="pill warn">borderline</span>}
              {e.detail && <small>{e.detail}</small>}
            </div>
            <span className="tl-tag">{GROUPS.find(([k]) => k === e.group)![1]}</span>
          </li>
        ))}
      </ol>
      {shown?.state === 'ready' && <p className="small-note">Rebuilt in {shown.seconds} s from {shown.fetched} data series, without order flow. Times are when a 5-minute candle closed{/GOLD|SILVER|CRUDE|NATGAS/.test(sym) ? '; calls and plans are checked every 10 minutes' : ''}. Rules of thumb, not a forecast.</p>}
    </div>
  );
}
