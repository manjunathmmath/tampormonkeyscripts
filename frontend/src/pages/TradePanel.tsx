import { DivBars } from '../components/Charts';
import { asOfQuery, nf, signed, tone, tradingDayNow } from '../lib/format';
import { Card, Loading, useLive } from './DashboardPanels';

interface Exit { exit: boolean; reasons: string[] }
export interface Panel {
  at: string;
  entry: { direction: 'LONG' | 'SHORT' | 'WAIT'; bullish: number; bearish: number; window: string; reasons: string[]; pcrWarning: string; pcr: number };
  now: { dir: 'LONG' | 'SHORT' | 'WAIT'; total: number; conf: number; subs: { label: string; value: number }[]; levels: { entry: number; stop: number; t1: number; t2: number } | null; triggered: boolean; option: string | null; avwap: { value: number; above: boolean | null } | null };
  pillars: { label: string; value: number }[];
  exit: { trend: number; n50Fut: number; bnFut: number; LONG: Exit; SHORT: Exit };
  top: { name: string; score: number; change: number; strong: boolean }[];
  indexDir: number;
  detail: { group: string; label: string; value: number }[];
  history: { t: string; score: number; leading: number; signal: string }[];
}

export const usePanel = () => useLive<Panel>(`/panel?day=${tradingDayNow()}${asOfQuery()}`, 300000);
/** The eight pillars the entry call is built from, as bars. */
export function PillarsCard() {
  const { data: p, err, at, changedAt } = usePanel();
  return (
    <Card at={at} changedAt={changedAt} title="Pillars" sub="NIFTY 50 and BANK NIFTY">
      {!p ? <Loading what="the pillars" err={err} /> : <DivBars dec={1} rows={p.pillars.map((x) => ({ key: x.label, label: x.label, value: x.value }))} />}
    </Card>
  );
}

/** Stocks whose own score is strong and points the way of the index futures. */
export function TopTradesCard() {
  const { data: p, err, at, changedAt } = usePanel();
  return (
    <Card at={at} changedAt={changedAt} title="Top trades" sub={p ? (p.indexDir > 0 ? 'with bullish index futures' : p.indexDir < 0 ? 'with bearish index futures' : 'index futures neutral') : undefined}>
      {!p ? (
        <Loading what="the stocks" err={err} />
      ) : p.top.length === 0 ? (
        <p className="muted state-note">No stock lines up with the index futures right now.</p>
      ) : (
        <ul className="tt-list">
          {p.top.map((t) => (
            <li key={t.name} className={t.score > 0 ? 'up' : 'dn'}>
              <a href={`#/chart/${encodeURIComponent(t.name)}`}><b>{t.name}</b></a>
              {t.strong && <span className="tag up">STRONG</span>}
              <span className={`num score-chip ${tone(t.score)}`}>{signed(t.score, 1)}</span>
              <span className={`num ${tone(t.change)}`}>{signed(t.change, 2)}%</span>
            </li>
          ))}
        </ul>
      )}
      <p className="small-note">Heaviest stocks of NIFTY 50 and BANK NIFTY. STRONG means a score of 3 or more either way. The old panel also filtered on volume against average; this one does not.</p>
    </Card>
  );
}

/** Every part of the composite score by instrument, then how the score moved through the day. */
export function ScoreDetailCard({ compact = false }: { compact?: boolean }) {
  const { data: p, err, at, changedAt } = usePanel();
  const groups = p ? [...new Set(p.detail.map((d) => d.group))] : [];
  const h = p?.history ?? [];
  // the drawing is stretched to the card, so its own size must be near the card's, or dots and times come out huge
  const W = compact ? 520 : 320;
  const H = compact ? 150 : 110;
  const vals = h.map((x) => x.score);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals, 1);
  const X = (i: number): number => (h.length < 2 ? W / 2 : (i / (h.length - 1)) * (W - 12) + 6);
  const Y = (v: number): number => 8 + (1 - (v - lo) / (hi - lo || 1)) * (H - 22);
  return (
    <Card at={at} changedAt={changedAt} title="Score through the day" sub={p ? `${h.length} reading${h.length === 1 ? '' : 's'}` : undefined}>
      {!p ? (
        <Loading what="the score history" err={err} />
      ) : (
        <>
          {h.length >= 2 ? (
            <svg className="hist" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Composite score by time">
              <line x1="0" x2={W} y1={Y(0)} y2={Y(0)} stroke="var(--muted)" strokeDasharray="3 3" />
              <path d={h.map((x, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(x.score).toFixed(1)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
              {h.map((x, i) => <circle key={x.t} cx={X(i)} cy={Y(x.score)} r={compact && h.length > 25 ? 2 : 3} fill={x.score >= 0 ? 'var(--up)' : 'var(--dn)'}><title>{`${x.t}: ${x.score} (${x.signal})`}</title></circle>)}
              <text x="4" y={H - 2} className="pay-t">{h[0]!.t}</text>
              <text x={W - 4} y={H - 2} textAnchor="end" className="pay-t">{h[h.length - 1]!.t}</text>
            </svg>
          ) : (
            <p className="muted">One reading so far ({h[0] ? `${h[0].t}: ${signed(h[0].score, 2)}` : 'none'}). The history fills each time you refresh, or as you step through snapshot times.</p>
          )}
          <details className="more-nums">
            <summary>Score detail by instrument</summary>
            {groups.map((g) => (
              <div key={g} className="sd-group">
                <h4>{g}</h4>
                <DivBars dec={1} rows={p.detail.filter((d) => d.group === g).map((d) => ({ key: d.label, label: d.label, value: d.value }))} />
              </div>
            ))}
          </details>
          {h.length > 0 && (
            <details className="more-nums">
              <summary>Readings</summary>
              <table className="tbl num"><thead><tr><th>Time</th><th>Score</th><th>Leading</th><th>Signal</th></tr></thead>
                <tbody>{[...h].reverse().map((x) => <tr key={x.t}><td>{x.t}</td><td className={tone(x.score)}>{signed(x.score, 2)}</td><td className={tone(x.leading)}>{signed(x.leading, 2)}</td><td>{x.signal}</td></tr>)}</tbody>
              </table>
            </details>
          )}
        </>
      )}
    </Card>
  );
}
