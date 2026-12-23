import { useEffect, useState } from 'react';
import { setAnswer } from '../lib/entryStore';
import { asOfQuery, nfi } from '../lib/format';
import { entryChecks, entryVerdict, oddsNumbers, readiness, MIN_DAYS, MIN_CASES, type CheckIn, type Odds } from '../lib/entryCheck';
import { useLive } from '../pages/DashboardPanels';

interface Row { label: string; price: number; risk: number; reward: number; toT1: Odds; toOne: Odds }
interface Res { ok: boolean; why?: string; price15: number; costPoints: number | null; days: number; rows: Row[] }

const px = (n: number): string => (Math.abs(n) < 1000 ? n.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : nfi(Math.round(n)));

/** Under the plan line: how many of the five checks pass now, and how often price reached the target before the stop over these distances in the past. */
export function EntryCheck({ name, day, input, gate }: { name: string; day: string; input: CheckIn; gate: string | null }) {
  const [open, setOpen] = useState(false);
  // the market guard is an NSE thing: a commodity does not ask for it
  const guard = input.guard;
  const checks = entryChecks({ ...input, guard });
  const own = entryVerdict({ ...input, guard });
  // the classic Focus gate leads: nothing here may say yes (or nearly) unless it shows an OI wall entry this way
  const held = gate != null && (own.tone === 'up' || own.title === 'WAIT FOR THE TURN');
  const verdict = held ? { tone: 'warn' as const, title: 'NO ENTRY', text: `The Focus gate does not allow it: ${gate}.` } : own;
  // the side panel shows this same answer
  useEffect(() => {
    setAnswer(name, { ...verdict, checks });
  }, [name, verdict.title, verdict.text, checks.filter((c) => c.ok).length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setAnswer(name, null), [name]);
  const r = readiness(checks);
  // the price is sent in steps of a tenth of the planned risk, so the history is not asked again on every tick
  const step = Math.abs(input.entry - input.stop) / 10 || 1;
  const rounded = Math.round(input.price / step) * step;
  const { data: o, err } = useLive<Res>(
    input.t1 != null
      ? `/insight/entryodds?name=${encodeURIComponent(name)}&day=${day}${asOfQuery()}&long=${input.long ? 1 : 0}&price=${rounded.toFixed(2)}&entry=${input.entry}&stop=${input.stop}&t1=${input.t1}`
      : `/insight/entryodds?name=${encodeURIComponent(name)}&day=${day}`,
    300000,
  );
  const now = o?.rows.find((x) => x.label === 'Price now');
  const enough = !!o && o.days >= MIN_DAYS;
  const n = now && o && enough ? oddsNumbers(now.toT1, now.risk, now.reward, o.costPoints) : null;
  const word = held ? 'WAIT' : r.word;
  const tone = word === 'READY' ? 'up' : word === 'ALMOST' ? 'warn' : 'flat';
  return (
    <div className="ec">
      <button type="button" className="ec-line" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`ec-badge ${tone}`}>{r.passed} of {checks.length} · {word}</span>
        <span className="ec-dots" aria-hidden="true">{checks.map((c) => <i key={c.label} className={c.ok ? 'on' : ''} title={c.label} />)}</span>
        {n ? <span className="num">T1 first <b>{n.win}%</b> of past cases · needs <b>{n.need}%</b></span> : <span className="muted">{input.t1 == null ? 'no target to count' : o ? (o.why ?? (enough ? 'no past figure at this price' : `not enough history (${o.days} days)`)) : err ? 'history not read' : 'counting…'}</span>}
        <span className="ec-more">{open ? '▾' : '▸'}</span>
      </button>
      <p className={`ec-verdict ${verdict.tone}`} title={`${verdict.title}. ${verdict.text}`}><b>{verdict.title}.</b> {verdict.text}{n && n.net < 0 && verdict.tone === 'up' ? ' But distances like these lost money on average in the past.' : ''}</p>
      {open && (
        <div className="ec-body">
          <ul className="ec-checks">{checks.map((c) => <li key={c.label}><b className={c.ok ? 'up' : 'dn'}>{c.ok ? '✓' : '✗'}</b> <b>{c.label}.</b> {c.text}</li>)}</ul>
          {o && input.t1 != null && <p className="small-note">The gain is 1.5 times the risk from <b className="num">{px(o.price15)}</b> {input.long ? 'or lower' : 'or higher'}.</p>}
          {o?.ok && (
            <div className="rp-scroll">
              <table className="rp-table num">
                <thead><tr><th>If you enter at</th><th>Risk / gain</th><th>T1 first · needed</th><th>Book at gain = risk</th><th>Average result</th></tr></thead>
                <tbody>
                  {o.rows.map((x) => {
                    const a = enough ? oddsNumbers(x.toT1, x.risk, x.reward, o.costPoints) : null;
                    const b = enough ? oddsNumbers(x.toOne, x.risk, x.risk, o.costPoints) : null;
                    return (
                      <tr key={x.label}>
                        <td><b>{px(x.price)}</b> <small className="muted">{x.label}</small></td>
                        <td>{px(x.risk)} / {px(x.reward)}</td>
                        <td>{a ? <><b className={a.win >= a.need ? 'up' : 'dn'}>{a.win}%</b> · {a.need}% <small className="muted">({a.neither}% neither)</small></> : 'too few'}</td>
                        <td>{b ? <><b className={b.win >= b.need ? 'up' : 'dn'}>{b.win}%</b> · {b.need}%</> : 'too few'}</td>
                        <td className={a ? (a.net > 0 ? 'up' : 'dn') : ''}>{a ? `${a.net > 0 ? '+' : ''}${a.net} × risk` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="small-note">
            Counted over {o?.days ?? 0} past sessions, a start every 30 minutes, same day only. The average result also counts the cases that reached neither, closed at the day’s end; {MIN_CASES} cases are needed to show a figure.
            {o?.costPoints != null ? ` Costs of about ${px(o.costPoints)} points a round trip on one futures lot are included (an estimate, without slippage).` : ' Costs are not included: the lot is not known.'}{' '}
            The percentages are about these distances only. They do not look at today's signals, so they are not the chance that this plan wins.
          </p>
        </div>
      )}
    </div>
  );
}
