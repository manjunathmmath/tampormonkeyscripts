import { useSyncExternalStore } from 'react';
import type { Check, Verdict } from './entryCheck';

export interface Answer extends Verdict { checks: Check[] }

/** The entry answer each chart is showing, so the header and the side panel repeat it word for word instead of working out their own. */
const answers = new Map<string, Answer>();
const listeners = new Set<() => void>();

export function setAnswer(name: string, v: Answer | null): void {
  const old = answers.get(name);
  if (!v) {
    if (!old) return;
    answers.delete(name);
  } else {
    if (old && old.title === v.title && old.text === v.text && JSON.stringify(old.checks) === JSON.stringify(v.checks)) return;
    answers.set(name, v);
  }
  listeners.forEach((l) => l());
}

export function useAnswer(name: string): Answer | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => answers.get(name) ?? null,
  );
}

/** the answer in one word for the chart header */
export const shortAnswer = (a: Verdict): string => (a.tone === 'up' ? 'ENTRY: YES' : a.title === 'WAIT FOR THE TURN' ? 'ENTRY: WAIT' : 'ENTRY: NO');
