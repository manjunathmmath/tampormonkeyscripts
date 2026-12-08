import { SideStrength } from './SideStrength';
import { useEffect, useState } from 'react';
import { api, type ConsensusResult } from '../api';
import { dayFor, nfi } from '../lib/format';
import { useAnswer } from '../lib/entryStore';
import { countPlans, OUTCOME, type PlanRecord } from '../lib/today';
import { q, useLive } from '../pages/DashboardPanels';

interface View { name: string; day: string; state: 'building' | 'ready' | 'error'; done: number; total: number; error?: string; plans?: PlanRecord[]; through: string | null }

const px = (n: number): string => (Math.abs(n) < 1000 ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : nfi(Math.round(n)));

/** The top of the side panel: the call, whether to enter at this price, and how today's plans have turned out. */
export function TodaySummary({ name, withAnswer = true }: { name: string; withAnswer?: boolean }) {
  const day = dayFor(name);
  const cons = useLive<ConsensusResult>(`/consensus?${q(name)}`, 120000).data;
  const answer = useAnswer(name);
  const [v, setV] = useState<View | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const load = (): void => {
      api<View>(`/insight/timeline?name=${encodeURIComponent(name)}&day=${day}`).then((r) => {
        if (!live) return;
        setV(r);
        timer = window.setTimeout(load, r.state === 'building' ? 3000 : 300000);
      }).catch(() => {
        if (live) timer = window.setTimeout(load, 30000);
      });
    };
    load();
    return () => {
      live = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [name, day]);
  const mine = v && v.name === name && v.day === day ? v : null;
  // while it is being brought up to date the last list stays on screen
  const plans = mine && (mine.state === 'ready' || mine.plans?.length) ? mine.plans ?? [] : null;
  const call = cons?.outcome ?? '';
  return (
    <section className="today-sum" aria-label="Summary">
      <p><b className={`call ${/LONG/.test(call) ? 'up' : /SHORT/.test(call) ? 'dn' : 'flat'}`}>{call || '…'}</b>{cons && <span className="muted"> {cons.agree} of {cons.voting} groups agree</span>}</p>
      <SideStrength cons={cons} />
      {withAnswer && <p className={answer ? `ts-answer ${answer.tone}` : 'ts-answer'}><b>Entry now:</b> {answer ? `${answer.title}. ${answer.text}` : 'no plan to judge'}</p>}
      <p>
        <b>Today:</b>{' '}
        {plans ? <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{countPlans(plans)} {plans.length ? (open ? '▾' : '▸') : ''}</button>
          : mine?.state === 'error' ? <span className="muted">could not be read: {mine.error}</span>
            : <span className="muted">reading today{mine?.total ? ` (${mine.done} of ${mine.total})` : ''}…</span>}
      </p>
      {open && plans && plans.length > 0 && (
        <ul className="ts-plans num">
          {[...plans].reverse().map((p) => (
            <li key={`${p.t}${p.entry}`}>
              <span>{p.t} <b className={p.long ? 'up' : 'dn'}>{p.long ? 'LONG' : 'SHORT'}</b> {px(p.entry)}</span>
              <span className={p.outcome === 'TARGET' ? 'up' : p.outcome === 'STOP' ? 'dn' : 'muted'}>{OUTCOME[p.outcome]}{p.ended ? ` ${p.ended}` : ''}</span>
              <small className="muted">stop {px(p.stop)}{p.t1 != null ? ` · target ${px(p.t1)}` : ''}</small>
            </li>
          ))}
        </ul>
      )}
      {open && <p className="small-note">Rebuilt from today's data{mine?.through ? ` up to ${mine.through}` : ''}, not a record of your screen or your trades. A few plans in one day are no win rate.</p>}
    </section>
  );
}
