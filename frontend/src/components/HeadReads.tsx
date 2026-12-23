import { useLive, q, type Outlook } from '../pages/DashboardPanels';
import { signed } from '../lib/format';

interface Cons { net: number; agree: number; voting: number }
interface Sqz { signal: { active: boolean; type: string; probability: number }; watch: { willBe: string; streak: number } | null }
interface Ofl { imb?: number; buy?: number; sell?: number; label?: string; unavailable?: string }

/** The three reads that used to sit low in the table, as chips in the chart header: the trade plan, a squeeze, and the order flow. */
export function HeadReads({ name }: { name: string }) {
  const o = useLive<Outlook>(`/outlook?${q(name)}`, 60000).data;
  const cons = useLive<Cons>(`/consensus?${q(name)}`, 300000).data;
  const sqz = useLive<Sqz>(`/squeeze?${q(name)}`, 120000).data;
  const ofl = useLive<Ofl>(`/orderflow?${q(name)}`, 15000).data;
  const plan = o?.plan as unknown as { long: boolean } | null | undefined;
  const conf = o ? ['', 'low', 'medium', 'high'][o.rank] : '';
  const sq = sqz
    ? sqz.signal.active
      ? { t: `${sqz.signal.type === 'SHORT_COVERING' ? 'Short covering' : 'Long unwinding'} · setup ${sqz.signal.probability}`, tone: sqz.signal.type === 'SHORT_COVERING' ? 'up' : 'dn', tip: 'An active squeeze in the futures: exit positions it hurts.' }
      : sqz.watch
        ? { t: `${/COVER/.test(sqz.watch.willBe) ? 'Shorts building, not covering yet' : 'Longs building, not unwinding yet'} · ${sqz.watch.streak} scans in a row`, tone: 'warn', tip: 'The pre-squeeze watch: the same futures reading several scans in a row. Not a squeeze yet.' }
        : null
    : null;
  const of = ofl && !ofl.unavailable && ofl.imb !== undefined ? ofl : null;
  return (
    <>
      {plan && o && (
        <span className={`hd-chip ${plan.long ? 'up' : 'dn'}`} title="The trade plan from today's metrics (not the 9:15 combo). Confidence is the agreement of independent signal groups.">
          <b>{o.forced ? 'Lean' : 'Plan'} {plan.long ? 'long' : 'short'}</b> {conf} confidence{cons ? ` · net ${signed(cons.net, 2)} · ${cons.agree} of ${cons.voting} groups` : ''}
        </span>
      )}
      {sq && <span className={`hd-chip ${sq.tone}`} title={sq.tip}><b>Squeeze</b> {sq.t}</span>}
      {of && <span className={`hd-chip ${(of.imb ?? 0) > 0.05 ? 'up' : (of.imb ?? 0) < -0.05 ? 'dn' : 'flat'}`} title={`Resting buy and sell orders in the futures: buy ${Math.round(of.buy ?? 0).toLocaleString('en-IN')} · sell ${Math.round(of.sell ?? 0).toLocaleString('en-IN')}`}><b>Order flow</b> {of.label ?? ''} {signed((of.imb ?? 0) * 100, 0)}%</span>}
    </>
  );
}
