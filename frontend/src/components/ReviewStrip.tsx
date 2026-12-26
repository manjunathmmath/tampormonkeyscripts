import { useState } from 'react';

export interface Step { id: string; label: string; tone: 'up' | 'dn' | 'warn' | 'none'; tip: string }

/** The old dashboard's review strip: each part of the page with its colour; a click goes there and ticks it off. */
export function ReviewStrip({ steps }: { steps: Step[] }) {
  const [seen, setSeen] = useState<string[]>([]);
  return (
    <nav className="review" aria-label="Review">
      {steps.map((s, i) => (
        <button key={s.id} className={`${s.tone} ${seen.includes(s.id) ? 'seen' : ''}`} title={s.tip} onClick={() => {
          setSeen((x) => (x.includes(s.id) ? x : [...x, s.id]));
          document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}>
          <i aria-hidden="true">{seen.includes(s.id) ? '✓' : i + 1}</i>{s.label}
        </button>
      ))}
    </nav>
  );
}
