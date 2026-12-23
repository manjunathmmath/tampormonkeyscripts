import { Movers, WatchOut, MarketLine, useBoard } from '../pages/NowBoard';

export interface DayJournal {
  trades: { id: string; time: string; symbol: string; side: 'long' | 'short' | null; pnl: number | null; setup: string; mistake: string }[];
  guard: { day: string; pnl: number; trades: number; maxDailyLoss: number; maxTrades: number; lossHit: boolean; tradesHit: boolean };
}
/** the market as a whole, before any one index: today in one line, the stocks moving it and what to watch out for */
export function MarketPanel({ names }: { names: string[] }) {
  const b = useBoard(names);
  return (
    <>
      <MarketLine b={b} />
      <div className="ix-pair">
        <Movers heat={b.heat.data} lines={b.lines} err={b.heat.err} />
        <WatchOut vix={b.vix} />
      </div>
    </>
  );
}
