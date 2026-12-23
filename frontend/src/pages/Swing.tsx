import { useState } from 'react';
import { api } from '../api';
import { Card, Loading, useLive } from './DashboardPanels';

interface Idea {
  name: string; side: 'BUY' | 'SELL'; ltp: number; entry: number | null; stop: number | null; target: number | null; rr: number | null; conviction: number | null;
  timing: string; days: number | null; skip: string; pick: boolean; action: string; since: string; exit: string;
  size: { qty: number; lots: number | null; lotSize: number | null; risk: number; value: number } | null;
}
interface View {
  day: string | null; want: string; running: boolean; done: number; total: number;
  market: { label: string; buy: number; sell: number } | null;
  ideas: Idea[]; dropped: { name: string; side: string; since: string }[];
  money: { capital: number; riskAmount: number };
}

const n = (x: number | null): string => (x == null ? '—' : x.toLocaleString('en-IN', { maximumFractionDigits: x < 1000 ? 1 : 0 }));

function Pick({ i, day, market, go }: { i: Idea; day: string; market: string; go: (name: string) => void }) {
  const buy = i.side === 'BUY';
  const against = buy ? /BEARISH/.test(market) : /BULLISH/.test(market);
  const s = i.size;
  return (
    <article className={`sw-card ${buy ? 'sw-buy' : 'sw-sell'}`}>
      <header>
        <button type="button" className="sw-name" onClick={() => go(i.name)} title="Open the chart">{i.name}</button>
        {i.since === day && <span className="sw-new">NEW</span>}
        <span className="sw-side">{i.side}</span>
      </header>
      <b className="sw-action">{i.action}</b>
      <dl>
        <div><dt>Entry</dt><dd>{n(i.entry)}</dd></div>
        <div><dt>Stop</dt><dd className="dn">{n(i.stop)}</dd></div>
        <div><dt>Target</dt><dd className="up">{n(i.target)}</dd></div>
        <div><dt>Reward : risk</dt><dd>{i.rr ?? '—'}</dd></div>
      </dl>
      {i.entry != null && i.stop != null && (
        <p className="sw-size">
          {s?.lotSize ? `1 futures lot (${s.lotSize}) loses ₹${n(Math.round(Math.abs(i.entry - i.stop) * s.lotSize))} if the stop hits` : `Stop is ₹${n(Math.abs(i.entry - i.stop))} a share away`}
        </p>
      )}
      <small className="muted">Close {n(i.ltp)} · strength {i.conviction ?? '—'} · {i.timing.toLowerCase()}{i.days != null ? `, ${i.days} days in` : ''}{against ? ' · against the market' : ''}</small>
      {i.exit && <small className="muted">{i.exit}</small>}
    </article>
  );
}

/** Swing trades from the daily scan: the few worth a look today, then every other strong signal and why it was passed over. */
export function Swing({ go }: { go: (name: string) => void }) {
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err2, setErr] = useState('');
  const { data: v, err } = useLive<View>(`/swing?r=${tick}`, 15000, true);
  if (!v) return err ? <Card title="Swing trades"><p className="dn state-note">{err}</p></Card> : <Loading what="swing trades" err={err} />;
  const scan = async (): Promise<void> => {
    setBusy(true); setErr('');
    try { await api('/swing/scan', { method: 'POST', body: {} }); setTick((x) => x + 1); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const market = v.market?.label ?? '';
  const picks = v.ideas.filter((i) => i.pick);
  const rest = v.ideas.filter((i) => !i.pick);
  const stale = v.day !== v.want;
  return (
    <>
      <Card title="Swing trades" sub={v.day ? `Daily candles up to ${v.day} · market: ${market.toLowerCase() || 'not read'}` : 'Not scanned yet'}>
        <div className="sw-top">
          <button type="button" className="chip" disabled={busy || v.running} onClick={() => void scan()}>{v.running ? `Scanning ${v.done} of ${v.total}…` : 'Scan now'}</button>
          <span className="muted">Scans by itself once a day after you log in to Kite.</span>
          {err2 && <span className="dn">{err2}</span>}
        </div>
        {stale && !v.running && <p className="state-note">These are from an older day. The {v.want} scan has not run yet.</p>}
        <p className="muted small-note">Picks are STRONG BUY or STRONG SELL only, without the late, stretched or low-reward ones, ranked by strength, how early the move is and reward for risk. The ranking has not been tested: check each chart before you act. A sell held overnight needs the stock future.</p>
      </Card>
      {(['BUY', 'SELL'] as const).map((side) => (
        <Card key={side} title={side === 'BUY' ? 'Buy picks' : 'Sell picks'} sub={side === 'BUY' ? 'Stage 2 confirmed' : 'Stage 4 confirmed'}>
          {picks.some((i) => i.side === side)
            ? <div className="sw-grid">{picks.filter((i) => i.side === side).map((i) => <Pick key={i.name} i={i} day={v.day!} market={market} go={go} />)}</div>
            : <p className="muted state-note">{v.running ? 'Still scanning.' : 'Nothing qualifies today. That is a normal result.'}</p>}
        </Card>
      ))}
      {v.dropped.length > 0 && (
        <Card title="No longer qualifies" sub="picked earlier: if you hold one, check your stop">
          <ul className="sw-drop">{v.dropped.map((d) => <li key={d.name + d.side}><button type="button" className="sw-name" onClick={() => go(d.name)}>{d.name}</button> {d.side} since {d.since}</li>)}</ul>
        </Card>
      )}
      {rest.length > 0 && (
        <Card title="Other strong signals" sub={`${rest.length} passed over`}>
          <div className="table-scroll">
            <table className="data">
              <thead><tr><th>Name</th><th>Side</th><th>Close</th><th>Entry</th><th>Stop</th><th>Target</th><th>Why not picked</th></tr></thead>
              <tbody>{rest.map((i) => <tr key={i.name}><td><button type="button" className="sw-name" onClick={() => go(i.name)}>{i.name}</button></td><td className={i.side === 'BUY' ? 'up' : 'dn'}>{i.side}</td><td className="num">{n(i.ltp)}</td><td className="num">{n(i.entry)}</td><td className="num">{n(i.stop)}</td><td className="num">{n(i.target)}</td><td>{i.skip || 'ranked below the top five'}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
