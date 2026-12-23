import { useState } from 'react';
import { api } from '../api';
import { useLive } from '../pages/DashboardPanels';

export interface HealthView {
  status: string;
  tone: 'flat' | 'up' | 'warn' | 'orange' | 'red' | 'blue';
  reason: string;
  advice: string;
  mine: boolean;
  long: boolean;
  entry: number;
  events: { t: string; status: string }[];
}

/** the plan's status for one name, read every 20 seconds */
export function usePlanStatus(name: string): { view: HealthView | null; reload: () => void } {
  const [n, setN] = useState(0);
  const { data } = useLive<{ view: HealthView | null }>(`/planhealth?name=${encodeURIComponent(name)}${n ? `&r=${n}` : ''}`, 20000, true);
  return { view: data?.view ?? null, reload: () => setN((x) => x + 1) };
}

/** Is the plan still behaving, in one strip; with "I'm in" to follow your own entry. */
export function PlanStatus({ name, view, onChange }: { name: string; view: HealthView | null; onChange: () => void }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!view) return null;
  const act = async (): Promise<void> => {
    setBusy(true); setMsg('');
    try {
      if (view.mine) await api(`/planhealth/position?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
      else await api('/planhealth/position', { method: 'POST', body: { name } });
      onChange();
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <div className={`ph ph-${view.tone}`} role="status">
      <b>{view.status}</b>
      {view.mine && <small className="ph-mine">your {view.long ? 'long' : 'short'} {view.entry.toLocaleString('en-IN')}</small>}
      <span title={`${view.reason} ${view.advice}`}>{view.reason} <em>{view.advice}</em></span>
      <button type="button" className="chip" disabled={busy} onClick={() => void act()} title={view.mine ? 'Stop following your entry' : 'You took this trade: follow it from the price now. Nothing is ordered.'}>{view.mine ? "I'm out" : "I'm in"}</button>
      {msg && <small className="dn">{msg}</small>}
    </div>
  );
}
