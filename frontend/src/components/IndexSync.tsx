import { useState } from 'react';
import { useLive, Card, Loading } from '../pages/DashboardPanels';
import { nfi, signed, tone } from '../lib/format';

interface State { name: string; call: string; dir: number; price: number | null; plan: { entry: number; stop: number; t1: number | null } | null; inZone: boolean }
interface Exit { at: string; price: number; why: string; r: number }
interface Signal { name: string; dir: number; at: string; price: number; stop: number; t1: number | null; exit2: Exit | null; exit3: Exit | null }
interface Rule { trades: number; wins: number; totalR: number; avgR: number }
interface View {
  at: string; states: State[]; side: number; guard: boolean; advice: { name: string; enter: boolean; why: string }[];
  against: { long: number; short: number }; today: Signal[]; summary: { two: Rule; three: Rule }; recording: boolean;
}

const label = (n: string): string => (n === 'NIFTY BANK' ? 'BANK NIFTY' : n);
const px = (n: number): string => nfi(Math.round(n));

function holding(side: 'long' | 'short', n: number): { tone: string; text: string } {
  if (n >= 2) return { tone: 'dn', text: `Holding a ${side}: EXIT, ${n} of 3 are against it.` };
  if (n === 1) return { tone: 'warn', text: `Holding a ${side}: one is against it, tighten the stop.` };
  return { tone: 'up', text: `Holding a ${side}: none against it. Your stop still applies.` };
}

/** NIFTY 50, BANK NIFTY and SENSEX read together: enter when all agree, leave on your stop, target, or two of three against. */
export function IndexSync({ compact = false, expanded = false }: { compact?: boolean; expanded?: boolean }) {
  const { data: v, err, at, changedAt } = useLive<View>('/insight/indexsync', 60000);
  const [open, setOpen] = useState(expanded);
  const word = (d: number): string => (d > 0 ? 'LONG' : d < 0 ? 'SHORT' : 'WAIT');
  const agreeing = v ? Math.max(v.states.filter((s) => s.dir > 0).length, v.states.filter((s) => s.dir < 0).length) : 0;
  const lean = v ? (v.states.filter((s) => s.dir > 0).length >= v.states.filter((s) => s.dir < 0).length ? 1 : -1) : 0;
  const head = !v ? '' : v.guard ? 'NO TRADE · market guard' : v.side ? `3 of 3 ${word(v.side)}` : agreeing ? `${agreeing} of 3 ${word(lean)} · wait` : 'No direction · wait';
  return (
    <Card title="Index sync" sub={v ? `read ${v.at}` : undefined} at={at} changedAt={changedAt}>
      {!v ? <Loading what="the three indices" err={err} /> : (
        <div className={`isync${compact ? ' compact' : ''}`}>
          <p className={`isync-head ${v.side && !v.guard ? (v.side > 0 ? 'up' : 'dn') : 'warn'}`}>{head}</p>
          <ul className="isync-rows">
            {v.states.map((s) => {
              const a = v.advice.find((x) => x.name === s.name)!;
              return (
                <li key={s.name}>
                  <a href={`#/chart/${encodeURIComponent(s.name)}`}><b>{label(s.name)}</b></a>
                  <span className={`call ${s.dir > 0 ? 'up' : s.dir < 0 ? 'dn' : 'flat'}`}>{word(s.dir)}</span>
                  <span className="num">{s.price != null ? px(s.price) : '—'}</span>
                  <span className="isync-do">
                    {a.enter ? <b className={s.dir > 0 ? 'up' : 'dn'}>ENTRY ZONE: {word(s.dir)}</b> : <span className="muted">wait: {a.why}</span>}
                    {s.plan && <small className="num"> entry {px(s.plan.entry)} · stop {px(s.plan.stop)}{s.plan.t1 != null && <> · T1 {px(s.plan.t1)}</>}</small>}
                  </span>
                </li>
              );
            })}
          </ul>
          {[holding('long', v.against.long), holding('short', v.against.short)].map((h) => <p key={h.text} className={`isync-hold ${h.tone}`}>{h.text}</p>)}
          <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} Record: {v.today.length} signal{v.today.length === 1 ? '' : 's'} today, {v.summary.two.trades} finished in all</button>
          {open && (
            <>
              {v.today.length > 0 && (
                <div className="rp-scroll">
                  <table className="rp-table num">
                    <thead><tr><th>Time</th><th>Index</th><th>Side</th><th>In at</th><th>Exit on two</th><th>Exit on all three</th></tr></thead>
                    <tbody>
                      {v.today.map((s) => (
                        <tr key={`${s.name}${s.at}`}>
                          <td>{s.at}</td><td>{label(s.name)}</td><td className={s.dir > 0 ? 'up' : 'dn'}>{word(s.dir)}</td><td>{px(s.price)}</td>
                          {[s.exit2, s.exit3].map((e, i) => <td key={i}>{e ? <><b className={tone(e.r)}>{signed(e.r, 2)}R</b> <small>{e.why.toLowerCase()} {e.at}</small></> : 'open'}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="small-note num">
                All finished signals — exit on two: {v.summary.two.wins} of {v.summary.two.trades} gained, {signed(v.summary.two.totalR, 2)}R in all. Exit on all three: {v.summary.three.wins} of {v.summary.three.trades} gained, {signed(v.summary.three.totalR, 2)}R.
                R is the result in units of the risk to the stop, before costs. Under 30 signals says very little.
              </p>
              <p className="small-note">Paper signals, recorded by the server while NSE trades{v.recording ? '' : ' (closed now)'}. The three indices share many stocks, so their agreeing is less than three separate proofs. Nothing places an order.</p>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
