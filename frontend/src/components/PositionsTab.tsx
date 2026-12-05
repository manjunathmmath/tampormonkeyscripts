import { useLive } from '../pages/DashboardPanels';

interface Row { symbol: string; exchange: string; product: string; qty: number; avg: number | null; ltp: number | null; pnl: number; underlying: string | null; vs: string; toStop: number | null }
interface Res { open: Row[]; totals: { pnl: number; open: number; closed: number } }

const money = (x: number): string => `${x >= 0 ? '+' : '−'}₹${Math.abs(x).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const px = (x: number | null): string => (x == null ? '—' : x.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Your open positions from Kite, read only; the ones on the name being looked at come first. */
export function PositionsTab({ name, onPick }: { name: string; onPick: (n: string) => void }) {
  const { data: d, err } = useLive<Res>('/positions', 10000, true);
  if (!d) return <p className="muted">{err ? `Positions: ${err}` : 'Reading your positions from Kite…'}</p>;
  const rows = [...d.open].sort((a, b) => Number(b.underlying === name) - Number(a.underlying === name));
  return (
    <>
      <p className="small-note">Day P&amp;L <b className={`num ${d.totals.pnl >= 0 ? 'up' : 'dn'}`}>{money(d.totals.pnl)}</b> <span className="muted">· {d.totals.open} open · {d.totals.closed} closed · read only</span></p>
      {rows.length ? (
        <table className="optc pos">
          <thead><tr><th>Contract</th><th>Quantity</th><th>Average</th><th>Last</th><th>P&amp;L</th><th>Against the plan?</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.exchange + r.symbol + r.product} className={r.underlying === name ? 'atm' : ''}>
                <td>{r.underlying ? <button type="button" className="link-btn" onClick={() => onPick(r.underlying!)}>{r.symbol}</button> : r.symbol}</td>
                <td className="num">{r.qty}</td>
                <td className="num">{px(r.avg)}</td>
                <td className="num">{px(r.ltp)}</td>
                <td className={`num ${r.pnl >= 0 ? 'up' : 'dn'}`}>{money(r.pnl)}</td>
                <td className={r.vs === 'against the plan' ? 'dn' : 'muted'}>{r.vs}{r.toStop != null && r.toStop <= 0 ? ' · past its stop' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">No open positions.</p>}
    </>
  );
}
