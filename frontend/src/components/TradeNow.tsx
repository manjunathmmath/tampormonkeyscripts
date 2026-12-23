import { useState } from 'react';
import { api } from '../api';
import { useLive } from '../pages/DashboardPanels';
import type { HealthView } from './PlanStatus';

export const TRADE_NOW_NAMES = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];
interface Levels { long: boolean; entry: number; stop: number; t1: number }
interface Call { day: string; at: string; long: boolean; entry: number; exitAt?: string; exit?: number; why?: string; r?: number }
interface Tally { n: number; target: number; stop: number; other: number; sumR: number }
export interface TradeNowView {
  state: { phase: 'WAIT' | 'READY' | 'ENTER' | 'HOLD' | 'EXIT'; text: string; levels: Levels | null; at: number } | null;
  open: boolean;
  record: { all: Tally; morning: Tally; afternoon: Tally };
  recent: Call[];
  days: number;
}

/** the card for one index, read every 15 seconds; nothing for other names */
export function useTradeNow(name: string): { data: TradeNowView | null; reload: () => void } {
  const [n, setN] = useState(0);
  const on = TRADE_NOW_NAMES.includes(name);
  const { data } = useLive<TradeNowView>(on ? `/tradenow?name=${encodeURIComponent(name)}${n ? `&r=${n}` : ''}` : '/health', on ? 15000 : 900000, on);
  return { data: on && data && 'record' in data ? data : null, reload: () => setN((x) => x + 1) };
}

const f = (v: number): string => Math.round(v).toLocaleString('en-IN');
const sign = (v: number): string => `${v > 0 ? '+' : ''}${v}`;
const WHY: Record<string, string> = { TARGET: 'target', STOP: 'stop', SIGNALS: 'signals turned', TIME: 'day end' };

export function TradeNow({ name, view, mine, onChange, details, onDetails }: { name: string; view: TradeNowView; mine: HealthView | null; onChange: () => void; details: boolean; onDetails: () => void }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const s = view.state;
  // your own trade outranks the card: it says what to do with what you hold
  const own = mine?.mine ? mine : null;
  const word = own ? (['STOPPED', 'TREND CHANGED'].includes(own.status) ? 'EXIT' : ['PROTECT PROFIT', 'BOOK SOME?'].includes(own.status) ? 'BOOK' : 'HOLD') : s?.phase ?? 'WAIT';
  const text = own ? `${own.reason} ${own.advice}` : s?.text ?? (view.open ? 'Reading the market…' : 'The market is closed.');
  const long = own ? own.long : s?.levels?.long;
  const tone = word === 'WAIT' ? 'flat' : word === 'READY' || word === 'BOOK' ? 'warn' : word === 'EXIT' ? 'red' : long ? 'up' : 'dn';
  const act = async (): Promise<void> => {
    setMsg('');
    try {
      if (own) await api(`/planhealth/position?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
      else await api('/planhealth/position', { method: 'POST', body: { name, levels: s?.levels } });
      onChange();
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  };
  const r = view.record;
  const row = (label: string, t: Tally) => (
    <tr><th>{label}</th><td>{t.n}</td><td>{t.target}</td><td>{t.stop}</td><td>{t.other}</td><td className={t.sumR > 0 ? 'up' : t.sumR < 0 ? 'dn' : ''}>{sign(t.sumR)}</td></tr>
  );
  return (
    <div className={`tn tn-${tone}`} role="status">
      <div className="tn-main">
        <b className="tn-word">{word}{word === 'WAIT' || long == null ? '' : long ? ' · LONG' : ' · SHORT'}</b>
        <span className="tn-text">{text}</span>
        {s?.levels && !own && (
          <span className="tn-levels num">Entry <b>{f(s.levels.entry)}</b> Stop <b>{f(s.levels.stop)}</b> Target <b>{f(s.levels.t1)}</b></span>
        )}
        {(own || word === 'ENTER' || word === 'HOLD') && <button type="button" className="chip" onClick={() => void act()} title={own ? 'Stop following your trade' : 'You took this trade: follow it. Nothing is ordered.'}>{own ? "I'm out" : "I'm in"}</button>}
      </div>
      <div className="tn-foot">
        <button type="button" className="tn-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          Record: {r.all.n ? `${r.all.n} calls · ${r.all.target} target · ${r.all.stop} stop · net ${sign(r.all.sumR)} R` : 'no calls yet'}
        </button>
        <button type="button" className="tn-link" aria-pressed={details} onClick={onDetails}>{details ? 'Hide details' : 'Why / details'}</button>
        {!view.open && s && <small className="muted">market closed</small>}
        {msg && <small className="dn">{msg}</small>}
      </div>
      {open && (
        <div className="tn-rec">
          <table>
            <thead><tr><th /><th>Calls</th><th>Target</th><th>Stop</th><th>Other</th><th>Net R</th></tr></thead>
            <tbody>{row('All', r.all)}{row('Before 12', r.morning)}{row('After 12', r.afternoon)}</tbody>
          </table>
          {view.recent.map((c, i) => (
            <div key={i} className="num tn-call">{c.day.slice(5)} {c.at} {c.long ? 'long' : 'short'} {f(c.entry)} → {c.exit != null ? f(c.exit) : ''} {c.exitAt} {WHY[c.why ?? ''] ?? ''} <b className={(c.r ?? 0) > 0 ? 'up' : 'dn'}>{sign(c.r ?? 0)} R</b></div>
          ))}
          <p className="small-note muted">{view.days} day{view.days === 1 ? '' : 's'} recorded. 1 R is the amount from entry to stop. Paper calls, no costs; these rules are not proven.</p>
        </div>
      )}
    </div>
  );
}
