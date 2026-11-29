import { nf, nfi, signed, tone } from '../lib/format';

export interface FutData {
  name: string; symbol: string; expiry: string; lotSize: number; remark: string; vwapPrice: number;
  quote: { open: number; high: number; low: number; close: number; volume: number; oi?: number };
  prev: { close: number; oi?: number };
}

const UP = new Set(['LONG', 'SHOT_COVERING', 'DEFENCE_BUY_ON_DECLINE', 'BULLS_CONSOLIDATING']);
const DOWN = new Set(['SHORT', 'LONG_UNWINDING', 'BEARS_CONSOLIDATING', 'DEFENCE_SELL_ON_RISE']);
const words = (r: string): string => r.replace('SHOT_', 'SHORT_').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** The futures of the charted name in one strip: price, premium over spot, average price, open interest and what they read as. */
export function FutBar({ f, spot, commodity }: { f: FutData; spot: number | null; commodity: boolean }) {
  const q = f.quote;
  const chg = f.prev.close ? ((q.close - f.prev.close) / f.prev.close) * 100 : null;
  const oiChg = q.oi != null && f.prev.oi ? ((q.oi - f.prev.oi) / f.prev.oi) * 100 : null;
  // for a commodity the charted price is the future itself, so there is no premium to show
  const premium = !commodity && spot != null ? q.close - spot : null;
  const vsAvg = f.vwapPrice ? q.close - f.vwapPrice : null;
  const read = UP.has(f.remark) ? 'up' : DOWN.has(f.remark) ? 'dn' : 'flat';
  const lots = (v: number): string => nfi(f.lotSize > 1 ? v / f.lotSize : v);
  const expiry = new Date(`${f.expiry}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  // each figure is a label over its value over one small note, in equal columns, so two charts side by side line up
  const item = (label: string, value: React.ReactNode, note: React.ReactNode, title: string) => (
    <span title={title}><small>{label}</small><b>{value}</b><em>{note}</em></span>
  );
  return (
    <div className="fut-grid num" aria-label={`Futures ${f.symbol}`}>
      <span className="fg-read" title="What price, the average price and open interest read as"><span className={`call ${read}`}>{words(f.remark)}</span></span>
      {item(`Future ${expiry}`, nf(q.close), <>{chg != null && <i className={tone(chg)}>{signed(chg)}%</i>}{premium != null && <> · prem <i className={tone(premium)}>{signed(premium)}</i></>}</>, `${f.symbol}, expiry ${f.expiry}${f.lotSize > 1 ? `, lot ${f.lotSize}` : ''}. Premium is futures minus spot.`)}
      {item('Avg price', f.vwapPrice ? nf(f.vwapPrice) : '—', vsAvg != null ? <i className={tone(vsAvg)}>future {vsAvg >= 0 ? 'above' : 'below'}</i> : '', 'Volume-weighted average of the day, and where the future stands against it')}
      {item('Open interest', q.oi != null ? lots(q.oi) : '—', oiChg != null ? `${signed(oiChg)}% today` : '', 'In lots, and the change from the previous day')}
      {item('High', nf(q.high), <>low {nf(q.low)}</>, "The day's high and low of the future")}
      {item('Volume', lots(q.volume), 'lots', 'Traded today, in lots')}
    </div>
  );
}
