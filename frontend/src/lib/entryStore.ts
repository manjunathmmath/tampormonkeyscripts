import { useSyncExternalStore } from 'react';
import type { Verdict } from './entryCheck';

/** The entry answer each chart is showing, so the side panel repeats it word for word instead of working out its own. */
const answers = new Map<string, Verdict>();
const listeners = new Set<() => void>();

export function setAnswer(name: string, v: Verdict | null): void {
  const old = answers.get(name);
  if (!v) {
    if (!old) return;
    answers.delete(name);
  } else {
    if (old && old.title === v.title && old.text === v.text) return;
    answers.set(name, v);
  }
  listeners.forEach((l) => l());
}

export function useAnswer(name: string): Verdict | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => answers.get(name) ?? null,
  );
}
