import type { OiAnalysis } from '../api';
import { nf, signed, tone } from '../lib/format';
import { aroundAtm, SPAN, type Slot } from '../lib/oiGroup';

const short = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 1000 ? `${(Math.abs(v) / 1000).toFixed(1)}k` : Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1).replace(/\.0$/, '')}`;

/** one strike: calls and puts, up from the middle line for a rise and down for a fall */
function Pair({ ce, pe, max }: { ce: number; pe: number; max: number }) {
  const bar = (v: number, x: number, cls: string) => {
    const h = (Math.abs(v) / max) * 17;
    return <rect x={x} y={v >= 0 ? 18 - h : 18} width="9" height={Math.max(1, h)} rx="1.5" className={`${cls}${v < 0 ? ' cut' : ''}`} />;
  };
  return (
    <svg viewBox="0 0 26 36" className="cmpo-svg" aria-hidden="true">
      <line x1="0" x2="26" y1="18" y2="18" />
      {bar(ce, 3, 'ce')}
      {bar(pe, 14, 'pe')}
    </svg>
  );
}

function Line({ slots, o, kind }: { slots: (Slot | null)[]; o: OiAnalysis; kind: 'oi' | 'obv' }) {
  const get = (s: Slot): [number, number] => (kind === 'oi' ? [s.chgCE, s.chgPE] : [s.obvCE, s.obvPE]);
  const have = slots.filter((s): s is Slot => !!s);
  const max = Math.max(1e-9, ...have.flatMap((s) => get(s).map(Math.abs)));
  const sum = (i: 0 | 1): number => have.reduce((a, s) => a + get(s)[i], 0);
  const top = Number(o.walls.resistance[0]?.strike);
  const floor = Number(o.walls.support[0]?.strike);
  return (
    <>
      <span className="cmpo-kind">{kind === 'oi' ? 'OI' : 'OBV'}</span>
      {slots.map((s, i) => (
        <span key={i} className={`cmpo-cell${i === SPAN ? ' atm' : ''}${s && Number(s.strike) === top ? ' top' : ''}${s && Number(s.strike) === floor ? ' floor' : ''}`}
          title={s ? `${s.strike}: calls ${short(get(s)[0])}, puts ${short(get(s)[1])}` : ''}>
          {s && <Pair ce={get(s)[0]} pe={get(s)[1]} max={max} />}
        </span>
      ))}
      <span className="cmpo-sum num"><em className="dn">{short(sum(0))}</em><em className="up">{short(sum(1))}</em></span>
    </>
  );
}

export interface CompareRow { name: string; o?: OiAnalysis; err?: string; verdict: string; lean: string }

/** Every name of a group on the same columns, so they can be compared at a glance: the middle column is each name's own at-the-money strike. */
export function OiCompare({ rows, show }: { rows: CompareRow[]; show: 'both' | 'oi' | 'obv' }) {
  return (
    <div className="card cmpo">
      <div className="cmpo-row head">
        <span>Name</span><span />
        {Array.from({ length: SPAN * 2 + 1 }, (_, i) => <span key={i} className={`cmpo-cell${i === SPAN ? ' atm' : ''}`}>{i === SPAN ? 'At price' : `${i > SPAN ? '+' : '−'}${Math.abs(i - SPAN)}`}</span>)}
        <span className="cmpo-sum">Total<em className="dn">calls</em><em className="up">puts</em></span>
      </div>
      {rows.map((r) => {
        const slots = r.o ? aroundAtm(r.o.rows) : [];
        return (
          <div key={r.name} className={`cmpo-row is-${r.lean}${show === 'both' ? ' two' : ''}`}>
            <a className="cmpo-name" href={`#/chart/${encodeURIComponent(r.name)}`}>
              <b>{r.name}</b>
              {r.o ? <><small className="num">{nf(r.o.ltp)} {r.o.changePct != null && <i className={tone(r.o.changePct)}>{signed(r.o.changePct)}%</i>}</small><span className={`call ${r.lean}`}>{r.verdict}</span></> : <small className="muted">{r.err ?? 'Loading…'}</small>}
            </a>
            {r.o && show !== 'obv' && <Line slots={slots} o={r.o} kind="oi" />}
            {r.o && show !== 'oi' && <Line slots={slots} o={r.o} kind="obv" />}
          </div>
        );
      })}
    </div>
  );
}
