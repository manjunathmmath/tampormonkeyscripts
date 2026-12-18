import { sides, type Group } from './sides';

export interface Stance { label: string; tone: 'up' | 'dn' | 'flat' | 'warn'; hint: string }

/**
 * One plain word for where an index stands, from how much of the signal weight leans each way and how many groups agree.
 * It describes the lean; whether to act is the entry check's job. Cut-offs are rules of thumb, not tested.
 */
export function stance(cons: { families?: Group[]; agree: number; voting: number; deadZoneBand?: { broken?: unknown } | null } | null | undefined): Stance | null {
  const s = sides(cons?.families);
  if (!cons || !s) return null;
  const lead = Math.max(s.long, s.short);
  const gap = Math.abs(s.long - s.short);
  const bull = s.long > s.short;
  const word = bull ? 'BULLISH' : 'BEARISH';
  const tone = bull ? 'up' : 'dn';
  const dz = !!cons.deadZoneBand && !cons.deadZoneBand.broken;
  if (cons.voting < 2) return { label: 'NOT ENOUGH DATA', tone: 'flat', hint: 'Fewer than two signal groups are voting, so there is no lean to read.' };
  if (gap < 20) return { label: 'MIXED · NO CLEAR SIDE', tone: 'flat', hint: `Long ${s.long}% against short ${s.short}%: the signals pull both ways. Better to wait than to guess.` };
  if (dz) return { label: `${bull ? 'WEAK BULLISH' : 'WEAK BEARISH'} · CHOPPY`, tone: 'warn', hint: 'Price sits inside the dead zone, where moves tend to be noise. Wait for it to leave the zone.' };
  if (lead >= 85 && cons.agree >= 3 && gap >= 70) return { label: `STRONG ${word}`, tone, hint: `${lead}% of the signal weight leans one way and ${cons.agree} of ${cons.voting} signal groups agree.` };
  if (gap >= 45) return { label: word, tone, hint: `${lead}% of the signal weight leans ${bull ? 'up' : 'down'}.` };
  return { label: `LEANING ${word}`, tone, hint: `A lean, not a strong one: long ${s.long}%, short ${s.short}%.` };
}
