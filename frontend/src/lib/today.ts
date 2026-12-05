/** today's plans of one instrument, counted. Only plans whose entry was reached are trades. */
export interface PlanRecord { t: string; long: boolean; entry: number; stop: number; t1: number | null; outcome: 'TARGET' | 'STOP' | 'DROPPED' | 'OPEN' | 'MISSED' | 'WAITING'; ended: string | null }

export const OUTCOME: Record<PlanRecord['outcome'], string> = {
  TARGET: 'Target reached', STOP: 'Stop hit', DROPPED: 'Dropped after entry', OPEN: 'Entered, still open', MISSED: 'Never entered', WAITING: 'Waiting for entry',
};

export function countPlans(plans: PlanRecord[]): string {
  if (!plans.length) return 'no plan yet';
  const n = (o: PlanRecord['outcome']): number => plans.filter((p) => p.outcome === o).length;
  const parts = [`${plans.length} plan${plans.length === 1 ? '' : 's'}`];
  const add = (count: number, one: string, many = one): void => {
    if (count) parts.push(`${count} ${count === 1 ? one : many}`);
  };
  add(n('TARGET'), 'target', 'targets');
  add(n('STOP'), 'stop', 'stops');
  add(n('DROPPED'), 'dropped');
  add(n('OPEN'), 'open');
  add(n('WAITING'), 'waiting');
  add(n('MISSED'), 'never entered');
  return parts.join(' · ');
}
