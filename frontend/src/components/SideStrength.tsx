import { sides, type Group } from '../lib/sides';

const TIP = 'Share of the signal groups’ weight leaning each way; the rest leans neither way. It shows how much the signals agree, not the chance of winning.';

/** The two sides of the call, side by side. */
export function SideStrength({ cons, compact }: { cons: object | null | undefined; compact?: boolean }) {
  const s = sides((cons as { families?: Group[] } | null | undefined)?.families);
  if (!s) return null;
  return (
    <div className={`sides${compact ? ' compact' : ''}`} title={TIP} aria-label={`Long ${s.long} percent, short ${s.short} percent`}>
      <span className="up">Long <b className="num">{s.long}%</b></span>
      <i className="sides-bar" aria-hidden="true"><u className="l" style={{ width: `${s.long}%` }} /><u className="s" style={{ width: `${s.short}%` }} /></i>
      <span className="dn">Short <b className="num">{s.short}%</b></span>
      {!compact && <small className="sides-note muted">Share of the signal weight leaning each way. Agreement, not the chance of winning.</small>}
    </div>
  );
}
