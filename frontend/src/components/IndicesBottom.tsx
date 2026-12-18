import { useState } from 'react';
import { Movers, WatchOut, MarketLine, useBoard } from '../pages/NowBoard';
import { PositionsTab } from './PositionsTab';
import { useLive } from '../pages/DashboardPanels';

export interface DayJournal {
  trades: { id: string; time: string; symbol: string; side: 'long' | 'short' | null; pnl: number | null; setup: string; mistake: string }[];
  guard: { day: string; pnl: number; trades: number; maxDailyLoss: number; maxTrades: number; lossHit: boolean; tradesHit: boolean };
}
interface AlertRow { id: number; at: number; name: string; kind: string; title: string; text: string; clearedAt: number | null; silent?: boolean }

const money = (x: number): string => `${x < 0 ? '−' : ''}₹${Math.abs(x).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const hm = (ms: number): string => new Date(ms + 19800000).toISOString().slice(11, 16);
const NOTES = 'groot.indices.notes';
type Notes = Record<string, { followed: boolean; text: string }>;
const readNotes = (): Notes => { try { return JSON.parse(localStorage.getItem(NOTES) ?? '{}') as Notes; } catch { return {}; } };

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="ixb-panel"><h3 className="ix-h">{title}</h3>{children}</section>;
}

function DayLimits({ j }: { j: DayJournal | null }) {
  if (!j) return <p className="muted">Reading today's journal…</p>;
  const g = j.guard;
  const bar = (v: number, max: number): React.ReactNode => max > 0 ? <i className="ixb-bar" role="img" aria-label={`${v} of ${max}`}><i style={{ width: `${Math.min(100, (v / max) * 100)}%` }} /></i> : null;
  return (
    <div className="ixb-limits">
      <p><b>Loss today</b> <span className={`num ${g.pnl < 0 ? 'dn' : 'up'}`}>{money(g.pnl)}</span>{g.maxDailyLoss > 0 ? <> of {money(g.maxDailyLoss)} allowed {bar(Math.max(0, -g.pnl), g.maxDailyLoss)}</> : <span className="muted"> · no loss limit set</span>}</p>
      <p><b>Trades today</b> <span className="num">{g.trades}</span>{g.maxTrades > 0 ? <> of {g.maxTrades} allowed {bar(g.trades, g.maxTrades)}</> : <span className="muted"> · no trade limit set</span>}</p>
      {(g.lossHit || g.tradesHit) && <p className="dn"><b>{g.lossHit ? 'Loss limit reached.' : 'Trade limit reached.'}</b> Stop for the day.</p>}
    </div>
  );
}

/** the strip under the rows: the market and events, your positions and limits, alerts and a short note */
export function IndicesBottom({ names, journal, commodities = false }: { names: string[]; journal: DayJournal | null; commodities?: boolean }) {
  const b = useBoard(names);
  const al = useLive<{ alerts: AlertRow[] }>('/alerts', 30000);
  const day = journal?.guard.day ?? new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const [notes, setNotes] = useState<Notes>(readNotes);
  const note = notes[day] ?? { followed: true, text: '' };
  const save = (n: { followed: boolean; text: string }): void => {
    const all = { ...notes, [day]: n };
    setNotes(all);
    try { localStorage.setItem(NOTES, JSON.stringify(all)); } catch { /* not saved */ }
  };
  const alerts = (al.data?.alerts ?? []).filter((a) => !a.silent && ['ENTRY_ZONE', 'LEVEL_NEAR', 'LEVEL_AT', 'SHORT_COVERING', 'LONG_UNWINDING', 'SYSTEM'].includes(a.kind)).slice(-6).reverse();
  return (
    <div className="ixb">
      <MarketLine b={b} />
      <div className="ixb-grid">
        <Panel title="Market and events">
          {!commodities && <Movers heat={b.heat.data} lines={b.lines} err={b.heat.err} />}
          <WatchOut vix={b.vix} />
        </Panel>
        <Panel title="Positions and today">
          <PositionsTab name={names[0]!} onPick={() => undefined} />
          <DayLimits j={journal} />
          {journal && journal.trades.length > 0 && (
            <ul className="ixb-list">{journal.trades.slice(-5).reverse().map((t) => <li key={t.id}><span className="num">{t.time || '—'}</span> {t.symbol} {t.side ?? ''} <b className={`num ${(t.pnl ?? 0) < 0 ? 'dn' : 'up'}`}>{t.pnl == null ? 'open' : money(t.pnl)}</b>{t.mistake && <span className="muted"> · {t.mistake}</span>}</li>)}</ul>
          )}
        </Panel>
        <Panel title="Alerts and note">
          {alerts.length ? (
            <ul className="ixb-list">{alerts.map((a) => <li key={a.id} className={a.clearedAt ? 'muted' : ''}><span className="num">{hm(a.at)}</span> <b>{a.name}</b> {a.title}{a.clearedAt ? ' (cleared)' : ''}</li>)}</ul>
          ) : <p className="muted">{al.err ? `Alerts: ${al.err}` : 'No alerts yet today.'}</p>}
          <div className="ixb-note">
            <span className="seg" role="group" aria-label="Did you follow the rules today?">
              <button type="button" className={note.followed ? 'on' : ''} onClick={() => save({ ...note, followed: true })}>Rules followed</button>
              <button type="button" className={!note.followed ? 'on' : ''} onClick={() => save({ ...note, followed: false })}>Broke a rule</button>
            </span>
            <input type="text" value={note.text} maxLength={200} placeholder="One line for today (kept on this device)" aria-label="Note for today" onChange={(e) => save({ ...note, text: e.target.value })} />
          </div>
        </Panel>
      </div>
    </div>
  );
}
