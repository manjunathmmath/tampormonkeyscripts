/** The consensus call as shown on screen. It says which way the signals lean, not that a trade should be taken (the entry verdict says that). */
export const leanWord = (outcome: string): string => outcome.replace(/GO (LONG|SHORT)/, 'LEANS $1');
