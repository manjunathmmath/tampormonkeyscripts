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
export function usePlanStatus(name: string): { view: HealthView | null } {
  const { data } = useLive<{ view: HealthView | null }>(`/planhealth?name=${encodeURIComponent(name)}`, 20000, true);
  return { view: data?.view ?? null };
}

/** Is the plan still behaving, in one strip. */
export function PlanStatus({ view }: { view: HealthView | null }) {
  if (!view) return null;
  return (
    <div className={`ph ph-${view.tone}`} role="status">
      <b>{view.status}</b>
      <span title={`${view.reason} ${view.advice}`}>{view.reason} <em>{view.advice}</em></span>
    </div>
  );
}
