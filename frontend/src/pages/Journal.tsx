import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Info } from '../components/Info';

interface Trade {
  id: string; day: string; time: string; symbol: string; side: 'long' | 'short' | null; qty: number;
  entry: number | null; exit: number | null; stop: number | null; pnlGiven: number | null;
  charges?: number | null; setup: string; mistake: string; note: string; source: 'manual' | 'kite'; pnl: number | null; gross: number | null; cost: number; r: number | null;
}
interface Stats { trades: number; open: number; wins: number; losses: number; winRate: number | null; pnl: number; avgWin: number | null; avgLoss: number | null; profitFactor: number | null; expectancy: number | null; avgR: number | null; rCount: number; maxDrawdown: number }
interface Group { key: string; trades: number; pnl: number; winRate: number | null }
interface View {
  trades: Trade[]; stats: Stats;
  bySetup: Group[];
  review: { mistakes: Group[]; weekdays: Group[]; hours: Group[]; sides: Group[] };
  charges: number;
  byDay: { day: string; pnl: number; total: number }[];
  guard: { day: string; pnl: number; trades: number; maxDailyLoss: number; maxTrades: number; lossHit: boolean; tradesHit: boolean };
}
type Form = Record<'id' | 'day' | 'time' | 'symbol' | 'side' | 'qty' | 'entry' | 'exit' | 'stop' | 'charges' | 'setup' | 'mistake' | 'note', string>;

const SETUPS = ['Breakout', 'Pullback to level', 'OI wall', 'Trend entry', 'Reversal', 'Option selling'];
const MISTAKES = ['Chased', 'No stop', 'Moved the stop', 'Exited early', 'Too big', 'Not in the plan'];
const money = (x: number | null | undefined): string => (x == null ? '—' : `${x < 0 ? '−' : ''}₹${Math.abs(x).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`);
const num = (x: number | null): string => (x == null ? '—' : x.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const tone = (x: number | null): string => (x == null || x === 0 ? '' : x > 0 ? 'up' : 'dn');
const blank = (): Form => ({ id: '', day: '', time: '', symbol: '', side: 'long', qty: '', entry: '', exit: '', stop: '', charges: '', setup: '', mistake: '', note: '' });
const toForm = (t: Trade): Form => ({ id: t.id, day: t.day, time: t.time, symbol: t.symbol, side: t.side ?? '', qty: String(t.qty || ''), entry: t.entry == null ? '' : String(t.entry), exit: t.exit == null ? '' : String(t.exit), stop: t.stop == null ? '' : String(t.stop), charges: t.charges == null ? '' : String(t.charges), setup: t.setup, mistake: t.mistake, note: t.note });

function csv(rows: Trade[]): void {
  const cols = ['day', 'time', 'symbol', 'side', 'qty', 'entry', 'exit', 'stop', 'gross', 'cost', 'pnl', 'r', 'setup', 'mistake', 'note', 'source'] as const;
  // a cell starting with = + - @ would run as a formula in a spreadsheet, so text cells are led by a quote
  const cell = (v: unknown): string => { const s = v == null ? '' : String(v); return `"${(typeof v === 'string' && /^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const body = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/csv' }));
  a.download = 'journal.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Cumulative P&L day by day, drawn as one line against zero. */
function Equity({ days }: { days: View['byDay'] }) {
  if (days.length < 2) return <p className="muted">The curve appears after two days with closed trades.</p>;
  const ys = [0, ...days.map((d) => d.total)];
  const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const x = (i: number): number => (i / (days.length - 1)) * 600;
  const y = (v: number): number => 110 - ((v - lo) / span) * 100;
  const last = days[days.length - 1]!.total;
  return (
    <svg className={`jr-equity ${last >= 0 ? 'up' : 'dn'}`} viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label={`Cumulative result ${money(last)} over ${days.length} days`}>
      <line x1="0" x2="600" y1={y(0)} y2={y(0)} className="zero" />
      <polyline points={days.map((d, i) => `${x(i)},${y(d.total)}`).join(' ')} />
    </svg>
  );
}

function Groups({ title, name, rows, empty }: { title: string; name: string; rows: Group[]; empty?: string }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {!rows.length ? <p className="muted">{empty ?? 'Nothing yet.'}</p> : (
        <div className="jr-scroll"><table className="jr-table"><thead><tr><th>{name}</th><th>Trades</th><th>Win</th><th>Result</th></tr></thead><tbody>
          {rows.map((r) => <tr key={r.key}><td>{r.key}</td><td className="num">{r.trades}</td><td className="num">{r.winRate == null ? '—' : `${r.winRate.toFixed(0)}%`}</td><td className={`num ${tone(r.pnl)}`}>{money(r.pnl)}</td></tr>)}
        </tbody></table></div>
      )}
    </section>
  );
}

/** Your own record of trades, what it adds up to, and a daily guard. Nothing here places or closes an order. */
export function Journal() {
  const [d, setD] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const load = (): Promise<void> => api<View>('/journal').then((r) => { setD(r); setErr(null); }).catch((e: Error) => setErr(e.message));
  useEffect(() => { void load(); }, []);

  const run = async (f: () => Promise<unknown>): Promise<void> => {
    setBusy(true); setMsg(null);
    try { await f(); await load(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const importKite = (): Promise<void> => run(async () => {
    const r = await api<{ added: number; updated: number; stillOpen: number }>('/journal/import', { method: 'POST', body: {} });
    setMsg(`${r.added} added, ${r.updated} updated${r.stillOpen ? `, ${r.stillOpen} still open (import again after closing)` : ''}.`);
  });
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!form) return;
    const { id, ...rest } = form;
    void run(async () => { await api('/journal', { method: 'POST', body: id ? form : rest }); setForm(null); });
  };
  const field = (k: keyof Form, label: string, extra: Record<string, unknown> = {}) => (
    <label>{label}<input value={form![k]} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} {...extra} /></label>
  );
  const s = d?.stats;
  const g = d?.guard;

  return (
    <div className="page jr-page">
      <header className="page-head">
        <div>
          <h1>Journal <Info text="Your trades and what they add up to. Import today brings in the positions you closed today from Kite (only today: Kite keeps no history here), with Kite's own P&L; set the side, stop, setup and mistake yourself. Results are after charges only if you set an average charge in Settings or on a trade; slippage is in your own prices. R is counted before charges. The daily guard uses the limits in Settings and only warns: the app places no orders." /></h1>
          <p className="sub">Record every trade, then see what actually works.</p>
        </div>
        <div className="jr-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void importKite()}>Import today from Kite</button>
          <button type="button" className="btn primary" onClick={() => setForm(blank())}>Add trade</button>
        </div>
      </header>
      {err && <p className="banner err">{err}</p>}
      {msg && <p className="banner">{msg}</p>}
      {!d && !err && <p className="muted state-note is-loading">Loading the journal…</p>}
      {g && (g.lossHit || g.tradesHit) && (
        <p className="banner err" role="alert"><b>Stop for today.</b> {g.lossHit ? `Today is ${money(g.pnl)}, past your loss limit of ${money(g.maxDailyLoss)}. ` : ''}{g.tradesHit ? `You have ${g.trades} trades, your limit is ${g.maxTrades}.` : ''}</p>
      )}

      {form && (
        <form className="card jr-form" onSubmit={submit}>
          <h3>{form.id ? 'Edit trade' : 'New trade'}</h3>
          <div className="jr-grid">
            {field('symbol', 'Symbol', { required: true, autoFocus: true })}
            <label>Side<select value={form.side} onChange={(e) => setForm({ ...form, side: e.target.value })}><option value="">Not set</option><option value="long">Long (bought first)</option><option value="short">Short (sold first)</option></select></label>
            {field('qty', 'Quantity', { type: 'number', min: 0, step: 'any' })}
            {field('entry', 'Entry price', { type: 'number', step: 'any' })}
            {field('exit', 'Exit price (blank = open)', { type: 'number', step: 'any' })}
            {field('stop', 'Planned stop', { type: 'number', step: 'any' })}
            {field('charges', 'Charges (blank = Settings average)', { type: 'number', step: 'any', min: 0 })}
            {field('day', 'Day (blank = today)', { type: 'date' })}
            {field('time', 'Entry time', { type: 'time' })}
            {field('setup', 'Setup', { list: 'jr-setups' })}
            {field('mistake', 'Mistake, if any', { list: 'jr-mistakes' })}
          </div>
          <label>Notes<textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
          <datalist id="jr-setups">{SETUPS.map((x) => <option key={x} value={x} />)}</datalist>
          <datalist id="jr-mistakes">{MISTAKES.map((x) => <option key={x} value={x} />)}</datalist>
          <div className="jr-actions"><button type="submit" className="btn primary" disabled={busy}>Save</button><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button></div>
        </form>
      )}

      {d && s && g && (
        <>
          <section className="card">
            <div className="eng-stats">
              <div className={`eng-stat ${g.lossHit || g.tradesHit ? 'warn' : ''}`}><span className="muted">Today</span><b className={`num ${tone(g.pnl)}`}>{money(g.pnl)}</b><small className="muted">{g.trades} trades{g.maxDailyLoss ? ` · limit ${money(g.maxDailyLoss)}` : ' · no loss limit set'}</small></div>
              <div className="eng-stat"><span className="muted">All trades</span><b className={`num ${tone(s.pnl)}`}>{money(s.pnl)}</b><small className="muted">{s.trades} closed{s.open ? ` · ${s.open} open` : ''}{d.charges ? ` · after ${money(d.charges)} charges` : ' · before charges'}</small></div>
              <div className="eng-stat"><span className="muted">Win rate</span><b className="num">{s.winRate == null ? '—' : `${s.winRate.toFixed(0)}%`}</b><small className="muted">{s.wins} won · {s.losses} lost</small></div>
              <div className="eng-stat"><span className="muted">Average win / loss</span><b className="num">{money(s.avgWin)} / {money(s.avgLoss)}</b><small className="muted">profit factor {s.profitFactor ?? '—'}</small></div>
              <div className="eng-stat"><span className="muted">Per trade</span><b className={`num ${tone(s.expectancy)}`}>{money(s.expectancy)}</b><small className="muted">{s.avgR == null ? 'add stops to see R' : `${s.avgR}R over ${s.rCount} with a stop`}</small></div>
              <div className="eng-stat"><span className="muted">Deepest fall</span><b className="num">{money(s.maxDrawdown)}</b><small className="muted">from a peak</small></div>
            </div>
            {s.trades > 0 && s.trades < 30 && <p className="muted small-note">Under 30 closed trades these figures can change a lot; do not read them as an edge yet.</p>}
          </section>

          {d.trades.length === 0 ? <p className="muted state-note">No trades yet. Import today's closed positions from Kite, or add one by hand.</p> : (
            <>
              <div className="jr-two">
                <section className="card"><h3>Result over time</h3><Equity days={d.byDay} /></section>
                <Groups title="By setup" name="Setup" rows={d.bySetup} />
              </div>
              <div className="jr-four">
                <Groups title="What mistakes cost" name="Mistake" rows={d.review.mistakes} />
                <Groups title="By weekday" name="Day" rows={d.review.weekdays} />
                <Groups title="By entry hour" name="Hour" rows={d.review.hours} empty="Add the entry time to a trade to see this." />
                <Groups title="Long or short" name="Side" rows={d.review.sides} empty="Set the side on a trade to see this." />
              </div>
              <section className="card">
                <div className="jr-head"><h3>Trades</h3><button type="button" className="btn" onClick={() => csv(d.trades)}>Export CSV</button></div>
                <div className="jr-scroll"><table className="jr-table">
                  <thead><tr><th>Day</th><th>Symbol</th><th>Side</th><th>Qty</th><th>Entry</th><th>Exit</th><th>Result</th><th>R</th><th>Setup</th><th>Mistake / notes</th><th /></tr></thead>
                  <tbody>{d.trades.map((t) => (
                    <tr key={t.id}>
                      <td className="num">{t.day}{t.time ? ` ${t.time}` : ''}</td><td><b>{t.symbol}</b></td><td>{t.side ?? '—'}</td><td className="num">{t.qty || '—'}</td>
                      <td className="num">{num(t.entry)}</td><td className="num">{num(t.exit)}</td><td className={`num ${tone(t.pnl)}`}>{t.pnl == null ? 'open' : money(t.pnl)}</td><td className={`num ${tone(t.r)}`}>{t.r ?? '—'}</td>
                      <td>{t.setup || '—'}</td><td className="jr-note" title={t.note}>{[t.mistake, t.note].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="jr-row-actions">
                        <button type="button" className="btn" onClick={() => { setForm(toForm(t)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button>
                        <button type="button" className="btn" onClick={() => { if (window.confirm(`Delete the ${t.symbol} trade of ${t.day}? This cannot be undone.`)) void run(() => api(`/journal?id=${encodeURIComponent(t.id)}`, { method: 'DELETE' })); }}>Delete</button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
