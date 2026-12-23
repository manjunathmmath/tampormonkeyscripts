import { leanWord } from './leanWord';
import type { Check } from './entryCheck';

/** The trading rulebook (docs/trading-rulebook.md) as live checks for one index. It reads what the app already knows and never decides for you. */
export type RuleStatus = 'pass' | 'fail' | 'warn' | 'na';
export interface Rule { id: string; label: string; status: RuleStatus; text: string; blocks: boolean }
export interface RuleIn {
  name: string;
  /** the consensus call, such as "GO LONG" */
  call: string;
  /** true when this index's options expire today (null when unknown) */
  expiryToday: boolean | null;
  /** minutes to the 15:30 close (null outside market hours) */
  minToClose: number | null;
  plan: { long: boolean } | null;
  /** the five entry checks the chart works out (null until the chart has them) */
  checks: Check[] | null;
  deadZone: boolean;
  /** Trade Focus gates that are red (null when not read yet) */
  redGates: number | null;
  /** the call of the index it is compared with (rule 8) */
  other: { name: string; call: string } | null;
  /** minutes to the next HIGH-impact event (negative = already started) */
  eventInMin: number | null;
  /** Weinstein stage 1 to 4 from the daily view (null when none) */
  stage: number | null;
  /** today's journal against the day limits (null when the journal is not read) */
  day?: { pnl: number; trades: number; maxLoss: number; maxTrades: number } | null;
}
export interface Verdict { tone: 'allow' | 'wait' | 'no'; title: string; text: string }

const side = (c: string): 1 | -1 | 0 => (/LONG/.test(c) ? 1 : /SHORT/.test(c) ? -1 : 0);
const word = (n: number): string => ['', 'basing', 'advancing', 'topping', 'declining'][n] ?? '';

/** minutes left to the NSE close, null on weekends and outside 09:15 to 15:30 (IST) */
export function minutesToClose(nowMs: number, mcx = false): number | null {
  const d = new Date(nowMs + 19800000);
  const wd = d.getUTCDay();
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const [from, to] = mcx ? [9 * 60, 23 * 60 + 30] : [9 * 60 + 15, 15 * 60 + 30];
  if (wd === 0 || wd === 6 || m < from || m >= to) return null;
  return to - m;
}

export function evaluate(i: RuleIn): { rules: Rule[]; verdict: Verdict } {
  const dir = side(i.call);
  const rules: Rule[] = [];
  const add = (id: string, label: string, status: RuleStatus, text: string, blocks = false): void => void rules.push({ id, label, status, text, blocks });

  add('expiry', 'Not an expiry-day option',
    i.expiryToday == null ? 'na' : i.expiryToday ? 'fail' : 'pass',
    i.expiryToday == null ? 'The expiry list is not read yet.' : i.expiryToday ? 'Options expire today. Rule 1: no expiry-day options.' : 'Not an expiry day.', i.expiryToday === true);
  add('overnight', 'Time to close',
    i.minToClose == null ? 'na' : i.minToClose <= 30 ? 'warn' : 'pass',
    i.minToClose == null ? 'Outside NSE hours.' : i.minToClose <= 30 ? `The market closes in ${i.minToClose} min. Rule 2: never carry a position overnight.` : `${i.minToClose} min to the close.`);
  add('call', 'The signals lean long or short', dir ? 'pass' : 'fail', i.call ? `The call is ${leanWord(i.call)}.` : 'The call is not read yet.', !dir);
  add('gates', 'No red Trade Focus gate', i.redGates == null ? 'na' : i.redGates ? 'fail' : 'pass', i.redGates == null ? 'The gates are not read yet.' : i.redGates ? `${i.redGates} gate${i.redGates === 1 ? ' is' : 's are'} red.` : 'No red gate.');
  add('dead', 'Price is not in the dead zone', i.deadZone ? 'fail' : 'pass', i.deadZone ? 'Price is inside the dead zone: wait for a 5-minute close outside it.' : 'Outside the dead zone.', i.deadZone);
  const planOk = !!i.plan && (!dir || (i.plan.long ? dir > 0 : dir < 0));
  add('plan', 'A plan with entry, exit and target', planOk ? 'pass' : 'fail', !i.plan ? 'No plan yet.' : planOk ? `A ${i.plan.long ? 'long' : 'short'} plan exists.` : 'The plan points the other way from the call.', !planOk);
  const ratio = i.checks?.[1];
  add('ratio', 'Reward at least 1.5 × risk from here', !ratio ? 'na' : ratio.ok ? 'pass' : 'fail', ratio ? ratio.text : 'Needs a plan.');
  const passed = i.checks ? i.checks.filter((c) => c.ok).length : null;
  add('checks', 'Entry check: all five pass', passed == null ? 'na' : passed === i.checks!.length ? 'pass' : 'fail', passed == null ? 'Needs a plan.' : `${passed} of ${i.checks!.length} pass.`);
  const od = i.other ? side(i.other.call) : 0;
  const disagree = !!dir && !!od && dir !== od;
  add('agree', `${i.other ? i.other.name : 'The other index'} agrees`, !i.other ? 'na' : disagree ? 'fail' : 'pass', !i.other ? 'Not read yet.' : disagree ? `${i.other.name} says ${i.other.call}.` : od ? `${i.other.name} says ${i.other.call}.` : `${i.other.name} has no direction.`);
  add('event', 'No HIGH-impact event close', i.eventInMin == null ? 'pass' : i.eventInMin >= -15 && i.eventInMin <= 30 ? 'warn' : 'pass', i.eventInMin != null && i.eventInMin >= -15 && i.eventInMin <= 30 ? (i.eventInMin >= 0 ? `A HIGH event in ${i.eventInMin} min.` : 'A HIGH event has just happened.') : 'None within 30 minutes.');
  const stageBlocks = i.stage != null && !!dir && !((dir > 0 && i.stage === 2) || (dir < 0 && i.stage === 4));
  add('stage', 'The stage allows this side', i.stage == null || !dir ? 'na' : stageBlocks ? 'fail' : 'pass', i.stage == null ? 'No stage for this name.' : !dir ? `Stage ${i.stage} ${word(i.stage)}.` : stageBlocks ? `Stage ${i.stage} ${word(i.stage)}: ${i.stage === 1 || i.stage === 3 ? 'no new trade' : dir > 0 ? 'longs only in Stage 2' : 'shorts only in Stage 4'}.` : `Stage ${i.stage} ${word(i.stage)}.`, stageBlocks);
  const dl = i.day;
  const lossHit = !!dl && dl.maxLoss > 0 && dl.pnl <= -dl.maxLoss;
  const tradesHit = !!dl && dl.maxTrades > 0 && dl.trades >= dl.maxTrades;
  add('limits', 'Within your day limits', !dl ? 'na' : lossHit || tradesHit ? 'fail' : dl.maxLoss <= 0 && dl.maxTrades <= 0 ? 'na' : 'pass',
    !dl ? 'The journal is not read yet.' : dl.maxLoss <= 0 && dl.maxTrades <= 0 ? 'Max loss and max trades are not set (Settings).' : lossHit ? `Today's loss has reached your limit (₹${dl.maxLoss}). Stop for the day.` : tradesHit ? `${dl.trades} trades today, your limit is ${dl.maxTrades}. Stop for the day.` : `${dl.trades} trade${dl.trades === 1 ? '' : 's'} and ₹${Math.round(dl.pnl)} today, inside your limits.`, lossHit || tradesHit);

  const block = rules.find((r) => r.blocks && r.status === 'fail');
  const sideWord = dir > 0 ? 'LONG' : 'SHORT';
  let verdict: Verdict;
  if (block) verdict = { tone: 'no', title: block.id === 'expiry' ? 'NO TRADE' : 'NO ENTRY', text: block.text };
  else if (rules.every((r) => r.status !== 'fail')) verdict = { tone: 'allow', title: `RULES ALLOW ${sideWord}`, text: 'Every rule that can be checked passes. The decision is yours.' };
  else {
    const first = i.checks?.find((c) => !c.ok);
    const f = rules.find((r) => r.status === 'fail')!;
    verdict = { tone: 'wait', title: 'WAIT', text: first ? first.text : f.text };
  }
  return { rules, verdict };
}

/** the Weinstein stage named in a daily verdict, such as "WATCH — SHORT forming (Stage 4)" (0 when none) */
export function stageOf(verdict: string | null | undefined): number {
  if (!verdict) return 0;
  const m = /stage ?([1-4])/i.exec(verdict);
  return m ? Number(m[1]) : /basing/i.test(verdict) ? 1 : /topping/i.test(verdict) ? 3 : 0;
}
export const stageName = (n: number): string => (n ? `Stage ${n} ${['', 'basing', 'advancing', 'topping', 'declining'][n]}` : '');
