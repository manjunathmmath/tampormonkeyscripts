import { useState } from 'react';
import { TopStats } from './TopStats';
import { quotes, type Quote } from '../api';
import { usePoll } from '../lib/hooks';
import { anyMarketOpen, nf, signed, tone } from '../lib/format';

const SYMS = [{ sym: 'NSE:INDIA VIX', label: 'VIX' }];

export function TopTickers() {
  const [q, setQ] = useState<Record<string, Quote>>({});
  const open = anyMarketOpen();
  usePoll(async () => {
    try {
      setQ(await quotes(SYMS.map((s) => s.sym)));
    } catch {
      /* the last prices stay */
    }
  }, open ? 5000 : 60000);
  const x = q['NSE:INDIA VIX'];
  const chg = x && x.ohlc.close ? ((x.last_price - x.ohlc.close) / x.ohlc.close) * 100 : null;
  // the VIX leads the first group of the stats; a rising VIX is the unfavourable colour
  const vix = (
    <a className="st" href="#/dashboard" title="India VIX: the expected size of the day's move. Higher means wider swings.">
      <small>VIX</small>
      <span className="num">{x ? nf(x.last_price) : '—'}{chg != null && <i className={tone(-chg)}> {signed(chg)}%</i>}</span>
    </a>
  );
  return (
    <div className="tickers" aria-label="Market numbers">
      <TopStats lead={vix} />
    </div>
  );
}
