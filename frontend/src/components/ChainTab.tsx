import type { OiAnalysis, OiStrikeView } from '../api';
import { nf } from '../lib/format';
import { Loading, q, useLive } from '../pages/DashboardPanels';

const WORD: Record<string, string> = { WRITE: 'Writing', BUY: 'Buying', COV: 'Covering', UNWIND: 'Unwinding' };
const word = (l: string): string => WORD[l.replace(/^(CE|PE)\s+/, '')] ?? l;
const pct = (v: number | null | undefined): React.ReactNode => (v == null ? <small>—</small> : <small className={v > 0 ? 'up' : v < 0 ? 'dn' : 'flat'}>{v > 0 ? '+' : ''}{v.toFixed(1)}%</small>);

/** The option chain around the money: premium, open interest, its change and what the volume says, calls on the left and puts on the right. */
export function ChainTab({ name }: { name: string }) {
  const { data: oi, err } = useLive<OiAnalysis>(`/oi?${q(name)}&strikes=8`, 120000);
  if (!oi) return <Loading what="the option chain" err={err} />;
  const most = Math.max(1, ...oi.rows.flatMap((r) => [Number(r.oiCE), Number(r.oiPE)]));
  const bar = (v: string, side: 'ce' | 'pe') => <i className={side} style={{ width: `${(Number(v) / most) * 100}%` }} />;
  const price = (r: OiStrikeView, side: 'CE' | 'PE') => {
    const p = side === 'CE' ? r.ltpCE : r.ltpPE;
    return <td className="num"><b>{p == null ? '—' : nf(p)}</b>{pct(side === 'CE' ? r.pctCE : r.pctPE)}</td>;
  };
  return (
    <>
      <p className="small-note muted">Expiry {oi.expiry} · PCR {oi.pcr} · change PCR {oi.chPcr}{oi.maxPain ? ` · max pain ${oi.maxPain.maxPainK}` : ''} · OI in {oi.unit}</p>
      <table className="optc">
        <thead><tr><th>Calls</th><th>OI change</th><th>OI</th><th>Price</th><th className="k">Strike</th><th>Price</th><th>OI</th><th>OI change</th><th>Puts</th></tr></thead>
        <tbody>
          {oi.rows.map((r) => (
            <tr key={r.strike} className={r.atm ? 'atm' : ''}>
              <td>{word(r.ceLabel)}</td>
              <td className="num">{r.chgCE}</td>
              <td className="num oi l">{bar(r.oiCE, 'ce')}<span>{r.oiCE}</span></td>
              {price(r, 'CE')}
              <th className="k num">{r.strike}</th>
              {price(r, 'PE')}
              <td className="num oi">{bar(r.oiPE, 'pe')}<span>{r.oiPE}</span></td>
              <td className="num">{r.chgPE}</td>
              <td>{word(r.peLabel)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
