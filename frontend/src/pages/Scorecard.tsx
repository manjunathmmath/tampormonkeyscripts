import { Card, Loading, useLive } from './DashboardPanels';

interface Tally { plans: number; entered: number; target: number; stopped: number; open: number; avgR: number | null; totalR: number }
interface Trade { day: string; name: string; t: string; long: boolean; forced: boolean; entry: number; stop: number; t1: number | null; outcome: string; r: number | null }
interface View { rules?: { wideStop: boolean; since: string }; days: number; from: string | null; all: Tally; groups: { label: string; tally: Tally }[]; trades: Trade[]; missed: string[] }

const n = (x: number | null): string => (x == null ? '—' : x.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const r = (x: number | null): string => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(2)}R`);
const tone = (x: number | null): string => (x == null || x === 0 ? '' : x > 0 ? 'up' : 'dn');

/** What happened to the probable-trade plans the recorder saved. */
export function Scorecard() {
  const q = useLive<View>('/scorecard', 60000, true);
  const v = q.data;
  if (!v) return <Loading what="the scorecard" err={q.err} />;
  const rows = [{ label: 'All plans', tally: v.all }, ...v.groups];
  return (
    <div className="page">
      <Card title="Scorecard" sub={v.from ? `${v.days} recorded day${v.days === 1 ? '' : 's'}, from ${v.from}` : 'nothing recorded yet'}>
        {v.rules && <p className="small-note muted">Plan rule "Wider minimum stop" has been <b>{v.rules.wideStop ? 'on' : 'off'}</b> since {v.rules.since}. Plans before that date used the other rule, so compare before and after with care.</p>}
        {v.all.entered < 30 && <p className="muted">Only {v.all.entered} entered plan{v.all.entered === 1 ? '' : 's'} so far. Under about 30 these figures can change a lot; do not read them as an edge.</p>}
        <table className="data">
          <thead><tr><th>Group</th><th>Plans</th><th>Entered</th><th>Target</th><th>Stopped</th><th>Still open</th><th>Average</th><th>Total</th></tr></thead>
          <tbody>
            {rows.map(({ label, tally: t }) => (
              <tr key={label}><td>{label}</td><td className="num">{t.plans}</td><td className="num">{t.entered}</td><td className="num">{t.target}</td><td className="num">{t.stopped}</td><td className="num">{t.open}</td><td className={`num ${tone(t.avgR)}`}>{r(t.avgR)}</td><td className={`num ${tone(t.totalR)}`}>{r(t.totalR)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted">R is a multiple of the risk (entry to stop): −1R is a full stop. A plan still open at the close is valued at the close. When one candle touched both, the stop is counted. No costs or slippage.</p>
        {v.missed.length > 0 && <p className="muted">No candles to check: {v.missed.join(', ')}.</p>}
      </Card>
      <Card title="Each plan" sub="newest first">
        <table className="data">
          <thead><tr><th>Day</th><th>Seen</th><th>Index</th><th>Side</th><th>Entry</th><th>Stop</th><th>Target 1</th><th>Result</th><th>R</th></tr></thead>
          <tbody>
            {v.trades.slice(0, 200).map((t) => (
              <tr key={`${t.day}${t.name}${t.t}`}><td className="num">{t.day}</td><td className="num">{t.t}</td><td>{t.name}</td><td>{t.forced ? 'weak ' : ''}{t.long ? 'long' : 'short'}</td><td className="num">{n(t.entry)}</td><td className="num">{n(t.stop)}</td><td className="num">{n(t.t1)}</td><td>{t.outcome}</td><td className={`num ${tone(t.r)}`}>{r(t.r)}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
