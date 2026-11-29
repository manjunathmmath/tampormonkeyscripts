import { useLive, Loading } from '../pages/DashboardPanels';
import type { PRow } from '../pages/Positional';
import { weighIndex } from '../lib/weighted';
import { BreadthLog, IndexReport } from './IndexReport';
import { nf, signed, tone } from '../lib/format';

interface Weights { asOf: string | null; full: Record<'NIFTY 50' | 'NIFTY BANK', Record<string, number>> }
const INDEXES = ['NIFTY 50', 'NIFTY BANK'] as const;

/** NIFTY 50 and BANK NIFTY: each stock's positional view with its index weight, and the share of the weight that leans each way. */
export function WeightedPositional({ rows, day, busy, onScan, go }: { rows: PRow[]; day?: string; busy: boolean; onScan: (names: string[]) => void; go: (p: string) => void }) {
  const { data: w, err } = useLive<Weights>('/data/weights', 600000);
  if (!w?.full) return <Loading what="the index weights" err={err} />;
  const all = [...new Set([...INDEXES, ...INDEXES.flatMap((i) => Object.keys(w.full[i] ?? {}))])];
  const have = new Set(rows.map((r) => r.name));
  const missing = all.filter((n) => !have.has(n));
  return (
    <>
      <div className="rp-bar">
        <button className="btn primary" disabled={busy} onClick={() => onScan(all)}>▸ Scan NIFTY 50 + BANK NIFTY ({all.length})</button>
        {missing.length > 0 && missing.length < all.length && <button className="btn" disabled={busy} onClick={() => onScan(missing)}>Scan the {missing.length} missing</button>}
        <span className="muted">Weights as of {w.asOf ?? 'the last download'}</span>
      </div>
      <div className="bu-grid">
        {INDEXES.map((index) => {
          const s = weighIndex(w.full[index] ?? {}, rows);
          const own = rows.find((r) => r.name === index);
          const cls = s.label === 'Bullish' ? 'up' : s.label === 'Bearish' ? 'dn' : 'flat';
          return (
            <section key={index} className="bu wp">
              <h3>{index} <span className={`call ${cls}`}>{s.label}</span></h3>
              <div className="wp-bar" role="img" aria-label={`${Math.round(s.bull)} percent of scanned weight bullish, ${Math.round(s.bear)} percent bearish`}>
                <i className="up" style={{ width: `${s.bull}%` }} /><i className="flat" style={{ width: `${s.other}%` }} /><i className="dn" style={{ width: `${s.bear}%` }} />
              </div>
              <p className="small-note num"><b className="up">{Math.round(s.bull)}% up</b> · {Math.round(s.other)}% no direction · <b className="dn">{Math.round(s.bear)}% down</b> · net <b className={tone(s.net)}>{signed(s.net, 0)}</b> · {Math.round(s.scanned)}% of the weight scanned</p>
              <p className="small-note">The index itself: <b>{own ? `${own.verdict}${own.convictionPct != null ? ` (${own.convictionPct}%)` : ''}` : 'not scanned'}</b></p>
              <IndexReport index={index} summary={s} rows={rows} day={day} />
              <h4 className="wp-h">Stocks by weight</h4>
              <div className="rp-scroll">
                <table className="rp-table num">
                  <thead><tr><th>Stock</th><th>Weight</th><th>Verdict</th><th>Conv</th><th>Price</th><th>20D</th></tr></thead>
                  <tbody>
                    {s.rows.map((x) => {
                      const r = rows.find((y) => y.name === x.name);
                      return (
                        <tr key={x.name}>
                          <td><button className="link-btn" onClick={() => go(`chart/${encodeURIComponent(x.name)}`)}>{x.name}</button></td>
                          <td><b>{x.weight.toFixed(2)}%</b></td>
                          <td className={x.dir > 0 ? 'up' : x.dir < 0 ? 'dn' : ''}>{x.verdict?.replace(/\s*\(.*\)/, '') ?? 'not scanned'}</td>
                          <td>{x.conviction != null ? `${x.conviction}%` : '—'}</td>
                          <td>{r ? nf(r.ltp) : '—'}</td>
                          <td className={tone(r?.pctChg20)}>{r ? `${signed(r.pctChg20, 1)}%` : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
      <BreadthLog />
      <p className="small-note">Shares are of the scanned weight; stocks with a watch, basing, topping or caution verdict count as no direction. A swing view on daily candles, not an intraday signal and not a forecast.</p>
    </>
  );
}
