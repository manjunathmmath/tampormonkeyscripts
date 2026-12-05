import { useEffect, useState } from 'react';
import { api } from '../api';
import { nf, nfi, signed, tone } from '../lib/format';
import { usePoll } from '../lib/hooks';
import { InsightModal } from '../components/Insights';
import { Icon } from '../components/Icon';

type Group = 'LONG_BUILD' | 'SHORT_BUILD' | 'SHORT_COVER' | 'LONG_UNWIND' | 'QUIET';
interface Row { name: string; group: Group; price: number; changePct: number; oiPct: number; premiumPct: number | null; volumeLots: number }
interface State { ready: boolean; running: boolean; done: number; total: number; at: number | null; prevDay: string | null; rows: Row[]; error: string | null }

const GROUPS: [Group, string, string, 'up' | 'dn'][] = [
  ['LONG_BUILD', 'Long build-up', 'Price up, open interest up: new buyers', 'up'],
  ['SHORT_BUILD', 'Short build-up', 'Price down, open interest up: new sellers', 'dn'],
  ['SHORT_COVER', 'Short covering', 'Price up, open interest down: sellers leaving', 'up'],
  ['LONG_UNWIND', 'Long unwinding', 'Price down, open interest down: buyers leaving', 'dn'],
];

/** Every F&O stock sorted by what its futures price and open interest did since the previous close. */
export function Buildup({ go }: { go: (p: string) => void }) {
  const [s, setS] = useState<State | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = async (refresh = false): Promise<void> => {
    try {
      setS(await api<State>(`/insight/buildup${refresh ? '?refresh=1' : ''}`));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  usePoll(() => load(), s?.running ? 4000 : 60000);
  useEffect(() => { void load(); }, []);
  const needle = q.trim().toUpperCase();
  const rows = (s?.rows ?? []).filter((r) => !needle || r.name.includes(needle));
  return (
    <div className="page buildup-page">
      <header className="page-head">
        <div>
          <h1>Futures build-up</h1>
          <p className="sub">Since the close of {s?.prevDay ?? '…'}{s?.at ? ` · read ${new Date(s.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : ''} · biggest open-interest change first</p>
        </div>
      </header>
      <div className="rp-bar">
        <input className="set-search" placeholder="Find a stock" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a stock" />
        <button className="btn" disabled={s?.running} onClick={() => void load(true)}>Refresh</button>
        {s?.running && <span className="pill warn" role="status">Reading {s.done} of {s.total}{s.ready ? ' (showing the last read)' : ''}</span>}
      </div>
      {(err || s?.error) && <p className="banner err" role="alert">{err ?? s?.error}</p>}
      {!s?.ready && !s?.error && !err && <p className="muted state-note">The first read of the day needs yesterday's open interest of every contract and takes a few minutes.</p>}
      {s?.ready && (
        <div className="bu-grid">
          {GROUPS.map(([g, title, help, side]) => {
            const list = rows.filter((r) => r.group === g).sort((a, b) => Math.abs(b.oiPct) - Math.abs(a.oiPct));
            return (
              <section key={g} className={`bu side-${side}`}>
                <h3>{title} <small>{list.length}</small></h3>
                <p className="small-note">{help}</p>
                <div className="rp-scroll">
                  <table className="rp-table num">
                    <thead><tr><th aria-label="Chart" /><th>Stock</th><th>Price</th><th>Change</th><th>OI</th><th>Premium</th><th>Lots</th></tr></thead>
                    <tbody>
                      {list.map((r) => (
                        <tr key={r.name}>
                          <td className="bu-chart"><button type="button" className="icon-btn" title={`Open ${r.name} in the Chart View`} aria-label={`Open ${r.name} in the Chart View`} onClick={() => go(`chart/${encodeURIComponent(r.name)}`)}><Icon name="chart" size={16} /></button></td>
                          <td><button className="link-btn" title={`Futures panel of ${r.name}`} onClick={() => setOpen(r.name)}>{r.name}</button></td>
                          <td>{nf(r.price)}</td>
                          <td className={tone(r.changePct)}>{signed(r.changePct)}%</td>
                          <td><b>{signed(r.oiPct, 1)}%</b></td>
                          <td className={tone(r.premiumPct)}>{r.premiumPct != null ? `${signed(r.premiumPct)}%` : '—'}</td>
                          <td>{r.volumeLots ? nfi(r.volumeLots) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!list.length && <p className="muted">None.</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <p className="small-note">Open interest is this month and next month together, so rolling over does not count. Moves under 0.2% in price or 1% in open interest are left out ({rows.filter((r) => r.group === 'QUIET').length} stocks). It shows what happened, not who traded or what comes next. Thin stocks with few lots are unreliable.</p>
      {open && <InsightModal name={open} start="futures" onClose={() => setOpen(null)} />}
    </div>
  );
}
