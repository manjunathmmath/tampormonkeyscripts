import { useState } from 'react';
import { nf, signed } from '../lib/format';
import { q, useLive, type Outlook } from '../pages/DashboardPanels';
import { nearestZones } from '../lib/desk';
import { verdictLine } from '../lib/verdictLine';

interface Gates { v: { call: string; headline: string; conf: string | null }; rows: { key?: string; title?: string; tone: string; line?: string; text?: string }[] }
interface Lx { status: string; reason?: string; agree: number; against: number }
interface Sr { spot: number | null; zones: { price: number; strength: number; items: { src: string }[] }[] }

const LABEL: Record<string, string> = { 'NIFTY BANK': 'BANK NIFTY', CRUDEOILM: 'CRUDE OIL' };

/** One column per name, with the same verdict the chart shows: the call, what to do, the plan's prices, whether the morning view still holds, and the levels either side. */
function Column({ name }: { name: string }) {
  // the chart's own reads and its own rule, so the two screens cannot disagree
  const { data: g, err } = useLive<Gates>(`/focus?${q(name)}`, 120000);
  const o = useLive<Outlook>(`/outlook?${q(name)}`, 120000).data;
  const cons = useLive<{ voting: number; agree: number }>(`/consensus?${q(name)}`, 300000).data;
  const lx = useLive<Lx>(`/livecontext?${q(name)}`, 120000).data;
  const sr = useLive<Sr>(`/levels?${q(name)}`, 300000).data;
  const [more, setMore] = useState(false);
  const plan = o?.ok ? o.plan : null;
  const line = verdictLine({ gates: g?.v ?? null, plan, voting: cons?.voting ?? null });
  const tone = line?.act === 'LONG' ? 'up' : line?.act === 'SHORT' ? 'dn' : line?.act === 'WAIT' ? 'wait' : 'flat';
  const why = line?.text.split(' · ')[1];
  const zones = sr?.spot ? nearestZones(sr.zones, sr.spot) : null;
  const px = sr?.spot ?? o?.spot ?? null;
  return (
    <article className={`dk is-${tone}`}>
      <header>
        <a href={`#/chart/${encodeURIComponent(name)}`}>{LABEL[name] ?? name}</a>
        <span className="num">{px != null ? nf(px) : ''}</span>
      </header>
      <div className="dk-call">
        <b>{line ? line.act : err ? 'Could not be read' : 'Reading…'}</b>
        {why && <span className="dk-reason">{why}</span>}
      </div>
      {cons && <p className="dk-do">{cons.agree} of {cons.voting} signal groups agree{g?.v.conf ? ` · ${g.v.conf.toLowerCase()} confidence` : ''}</p>}
      <dl className="dk-plan num">
        <div><dt>Entry</dt><dd>{plan ? nf(plan.entryPx) : '—'}</dd></div>
        <div><dt>Stop</dt><dd className="dn">{plan ? nf(plan.stop) : '—'}</dd></div>
        <div><dt>Target</dt><dd className="up">{plan?.t1 ? nf(plan.t1.price) : '—'}</dd></div>
      </dl>
      <p className="dk-planline">{plan ? `${plan.long ? 'Long' : 'Short'} plan from price levels${line && line.act !== 'LONG' && line.act !== 'SHORT' ? ': not a signal to enter now' : ''}` : 'No price plan'}</p>
      <ul className="dk-facts num">
        <li><span>Resistance</span><b>{zones?.above ? <>{nf(zones.above.price)} <small>{signed(zones.above.price - px!, 0)}</small></> : '—'}</b></li>
        <li><span>Support</span><b>{zones?.below ? <>{nf(zones.below.price)} <small>{signed(zones.below.price - px!, 0)}</small></> : '—'}</b></li>
        <li><span>Morning view</span><b className={lx?.status === 'STALE' ? 'dn' : lx?.status === 'WEAKENING' ? 'warn' : ''}>{!lx ? '…' : lx.reason ? 'Not read' : `${lx.status.toLowerCase()} · ${lx.agree} for, ${lx.against} against`}</b></li>
      </ul>
      {g && g.rows.length > 0 && (
        <>
          <button className="dk-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide the checks' : 'The five checks'}</button>
          {more && <ul className="dk-why">{g.rows.map((r, i) => <li key={i} className={r.tone === 'good' ? 'up' : r.tone === 'bad' ? 'dn' : r.tone === 'warn' ? 'warn' : ''}>{r.line ?? r.text}</li>)}</ul>}
        </>
      )}
    </article>
  );
}

export function DecisionDesk({ names }: { names: string[] }) {
  return <div className="dk-row">{names.map((n) => <Column key={n} name={n} />)}</div>;
}
