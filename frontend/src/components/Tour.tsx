import { useEffect, useState } from 'react';
import { TOUR, TOUR_KEY } from '../lib/tour';

/** The walkthrough bar: stays on screen while it moves from screen to screen; the place is remembered through a reload. */
export function Tour({ go }: { go: (page: string) => void }) {
  const [at, setAt] = useState<number | null>(() => {
    const v = localStorage.getItem(TOUR_KEY);
    return v == null ? null : Math.min(TOUR.length - 1, Math.max(0, Number(v) || 0));
  });
  const [small, setSmall] = useState(false);

  const show = (i: number | null): void => {
    setAt(i);
    if (i == null) { localStorage.removeItem(TOUR_KEY); return; }
    localStorage.setItem(TOUR_KEY, String(i));
    go(TOUR[i]!.page);
  };
  useEffect(() => {
    const on = (e: Event): void => { setSmall(false); show((e as CustomEvent<number>).detail ?? 0); };
    window.addEventListener('groot:tour', on);
    return () => window.removeEventListener('groot:tour', on);
  });

  if (at == null) return null;
  const s = TOUR[at]!;
  return (
    <aside className="tourbar" aria-label="Walkthrough">
      <header>
        <span className="muted">{s.part} · {at + 1} of {TOUR.length}</span>
        <button type="button" className="link-btn" onClick={() => setSmall(!small)}>{small ? 'Show' : 'Hide'} text</button>
        <button type="button" className="link-btn" onClick={() => show(null)}>End</button>
      </header>
      <b>{s.title}</b>
      {!small && (
        <div className="tour-text">
          <p>{s.what}</p>
          <ul>{s.look.map((l) => <li key={l}>{l}</li>)}</ul>
          <p><i>Try: {s.try}</i></p>
        </div>
      )}
      <footer>
        <button type="button" className="chip" disabled={at === 0} onClick={() => show(at - 1)}>Back</button>
        <button type="button" className="chip" onClick={() => show(at === TOUR.length - 1 ? null : at + 1)}>{at === TOUR.length - 1 ? 'Finish' : 'Next'}</button>
      </footer>
    </aside>
  );
}
