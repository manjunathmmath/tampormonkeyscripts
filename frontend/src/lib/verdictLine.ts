import { poorPlan } from './entryCheck';

/** The chart's one line: whether to act, never a price. The plan line under it supplies entry, stop and target. */
export interface VerdictLine { act: 'LONG' | 'SHORT' | 'WAIT' | 'NO TRADE'; text: string }
export const MIN_GROUPS = 2;

export function verdictLine(i: {
  gates: { call: string; headline: string } | null;
  plan: { long: boolean; entryPx: number; stop: number; t1: { price: number } | null } | null;
  voting: number | null;
}): VerdictLine | null {
  const { gates, plan, voting } = i;
  if (!gates) return null;
  const none = (why: string): VerdictLine => ({ act: 'NO TRADE', text: `NO TRADE · ${why}` });
  const wait = (why: string): VerdictLine => ({ act: 'WAIT', text: `WAIT · ${why}` });
  const h = gates.headline;
  if (/^NO TRADE/.test(h)) return none(/direction/i.test(h) ? 'no clear direction' : 'the gates rule it out');
  if (voting != null && voting < MIN_GROUPS) return none(`only ${voting} signal group${voting === 1 ? '' : 's'} with data`);
  if (!plan) return none('no plan yet');
  if (!plan.t1) return none('the plan has no target');
  if (poorPlan(plan.entryPx, plan.stop, plan.t1.price)) return none('target too small for the stop');
  const side = plan.long ? 'LONG' : 'SHORT';
  if (gates.call === side) return { act: side, text: side };
  if (/moving against/i.test(h)) return wait('price is moving against the signals');
  if (/dead zone/i.test(h)) return wait('price is in a dead zone');
  if (/disagree/i.test(h) || gates.call === 'LONG' || gates.call === 'SHORT') return wait('signals disagree');
  if (/loading|not loaded|not enough data/i.test(h)) return wait('data still loading');
  return wait('no entry yet');
}
