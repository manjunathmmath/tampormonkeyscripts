import { useState } from 'react';
import type { PRow } from '../pages/Positional';
import { signed } from '../lib/format';
import { agreement, explain, timing, type Deep } from '../lib/positionalCheck';

const MCX = /^(GOLD|SILVER|CRUDE|NATGAS|NATURALGAS|COPPER|ZINC|ALUMIN|LEAD|NICKEL)/;

/** the old screener's plain wording: the colour follows the direction the message points to */
const TREND: Record<number, string> = { 1: 'Basing', 2: 'Uptrend', 3: 'Stalled', 4: 'Downtrend' };

/** the trend the stock is in, then what usually came first over the next 5 sessions */
export function bounceRead(b: PRow['bounce'], stage?: number): { main: string; sub: string; tone: string; tip: string } {
  if (!b) return { main: '—', sub: '', tone: 'muted', tip: 'Not enough daily history, or this row was read before this column existed: scan again.' };
  const down = b.kind === 'bounce';
  const all = b.allPct != null ? ` All days on this side: ${b.allPct}% of ${b.allN}.` : '';
  const tip = `Past days ${down ? 'below' : 'above'} the 200-day average with a similar 20-day move, ${down ? 'rising' : 'falling'} 1 ATR before ${down ? 'falling' : 'rising'} 1 ATR further, within 5 sessions.${all} About 50% is what chance gives. Past frequency, not a forecast.`;
  if (b.pct == null) return { main: 'Too few similar cases', sub: `${b.n} past cases`, tone: 'muted', tip };
  const trend = (stage ? TREND[stage] : undefined) ?? (down ? 'Below 200-day' : 'Above 200-day');
  const move = down ? 'bounce' : 'dip';
  const [say, tone] = b.pct >= 65 ? [`${move} often came first`, down ? 'up' : 'dn'] : b.pct <= 35 ? [`${move} rarely came first`, down ? 'dn' : 'up'] : [`${move} is a coin toss`, 'muted'];
  const k = Math.round((b.pct * b.n) / 100);
  return { main: `${trend} · ${say}`, sub: `${down ? 'rose' : 'fell'} first in ${k} of ${b.n} cases${b.n < 20 ? ' · few' : ''}`, tone: tone!, tip };
}

const price = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 1 }));
const isLong = (r: PRow): boolean => r.stop != null && r.entry != null && r.stop < r.entry;
const line = (r: PRow): string => `${r.name}: ${r.verdict}${r.convictionPct != null ? ` (${r.convictionPct}%)` : ''}, LTP ${price(r.ltp)}${r.entry != null ? `, entry ${price(r.entry)}, stop ${price(r.stop)}, target ${price(r.target)}` : ''}${r.since ? `, ${r.since.label}` : ''}`;

export const telegramText = (rows: PRow[], day: string): string => [`Positional screener, data as of ${day}`, ...rows.map(line)].join('\n');

/** READY = the tradeable rule and not already late; WATCH = a plan with conviction 40 or more that is not there yet */
export function ideasOf(rows: PRow[]): { ready: PRow[]; watch: PRow[] } {
  const planned = rows.filter((r) => r.entry != null && r.stop != null && r.target != null && !/caution/i.test(r.verdict));
  const rank = (a: PRow, b: PRow): number => (b.convictionPct ?? 0) - (a.convictionPct ?? 0);
  const ready = planned.filter((r) => r.tradeable && r.since?.label !== 'LATE').sort(rank);
  const watch = planned.filter((r) => !ready.includes(r) && (r.convictionPct ?? 0) >= 40).sort(rank);
  return { ready, watch };
}

export function PositionalIdeas({ rows, day, go, dayFor }: { rows: PRow[]; day: string; go: (p: string) => void; dayFor: (n: string) => string }) {
  const { ready, watch } = ideasOf(rows);
  const [copied, setCopied] = useState(false);
  const card = (r: PRow, waiting: boolean) => (
    <div key={r.name} className={`idea ${isLong(r) ? 'long' : 'short'}`}>
      <header><span className={`vchip ${isLong(r) ? 'up' : 'dn'}`}>{isLong(r) ? 'Long' : 'Short'}</span><b>{r.name}</b><small className="muted">{r.convictionPct}%</small></header>
      <dl className="num">
        <div><dt>Entry</dt><dd>{price(r.entry)}</dd></div>
        <div><dt>Stop</dt><dd className="dn">{price(r.stop)}</dd></div>
        <div><dt>Target</dt><dd className="up">{price(r.target)}</dd></div>
        <div><dt>LTP</dt><dd>{price(r.ltp)}</dd></div>
      </dl>
      <p>{[r.verdict, r.trendLabel, r.breakoutLabel, `20 days ${signed(r.pctChg20, 1)}%`, r.since ? `${r.since.label}: ${r.since.advice}` : ''].filter(Boolean).join(' · ')}</p>
      {waiting && <p className="muted">Waiting for: {r.since?.label === 'LATE' ? 'a pullback; the move is already far along' : 'the trend and the day’s signals to confirm'}</p>}
      <button className="chip" onClick={() => go(`chart/${encodeURIComponent(r.name)}/${dayFor(r.name)}`)}>Open chart</button>
    </div>
  );
  return (
    <section className="card ideas">
      <header className="ideas-head">
        <b>Ideas <small className="muted">from {rows.length} scanned names</small></b>
        <button className="chip" onClick={() => void navigator.clipboard.writeText(telegramText([...ready, ...watch], day)).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
      </header>
      <h4 className="up">Ready ({ready.length})</h4>
      {ready.length ? <div className="idea-grid">{ready.slice(0, 8).map((r) => card(r, false))}</div> : <p className="muted">Nothing meets the Tradeable rule in this scan. That is a valid result.</p>}
      <h4 className="warn">Watch ({watch.length})</h4>
      {watch.length ? <div className="idea-grid">{watch.slice(0, 8).map((r) => card(r, true))}</div> : <p className="muted">Nothing on watch.</p>}
      <small className="muted">Conviction is how many of the screener’s own checks line up, not a tested win rate. Not investment advice.</small>
    </section>
  );
}

function Marks({ title, read }: { title: string; read: ReturnType<typeof timing> }) {
  if (read.pct == null) return null;
  const t = read.pct >= 70 ? 'up' : read.pct >= 45 ? 'warn' : 'dn';
  return (
    <div className="chk">
      <b className={t}>{title}: {read.pct}% · {read.word}</b>
      <div>{read.marks.map((m) => <span key={m.label} className={`chk-m ${m.s > 0 ? 'up' : m.s < 0 ? 'dn' : 'muted'}`} title={m.why}>{m.s > 0 ? '✓' : m.s < 0 ? '✗' : '–'} {m.label}</span>)}</div>
      {read.marks.some((m) => m.s < 0) && <small className="muted">Against: {read.marks.filter((m) => m.s < 0).map((m) => m.why).join(' ')}</small>}
    </div>
  );
}

export function PositionalChecks({ r, market }: { r: PRow; market: Parameters<typeof agreement>[1] }) {
  const [why, setWhy] = useState(false);
  const d = r as Deep;
  const kite = d.token ? `https://kite.zerodha.com/markets/ext/chart/web/tvc/${MCX.test(r.name) ? 'MCX' : 'NSE'}/${encodeURIComponent(r.name)}/${d.token}` : null;
  return (
    <div className="pos-checks">
      <Marks title="Signal agreement" read={agreement(d, market)} />
      <Marks title="Entry timing" read={timing(d)} />
      <small className="muted">Checklists, not a chance of profit.</small>
      <div className="chk-btns">
        <button className={`chip ${why ? 'on' : ''}`} aria-expanded={why} onClick={() => setWhy(!why)}>Explain</button>
        {kite && <a className="chip" href={kite} target="_blank" rel="noopener noreferrer">Kite chart ↗</a>}
      </div>
      {why && <dl className="explain">{explain(d).map((x) => <div key={x.title}><dt>{x.title}</dt><dd>{x.text}</dd></div>)}</dl>}
    </div>
  );
}
