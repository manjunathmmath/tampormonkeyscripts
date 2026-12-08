import { useEffect, useState } from 'react';
import { api } from '../api';

interface Chip { expiry: string }
interface Row { name: string; options: Chip[] }
interface View { today: string; indices: Row[] }

const istNow = (): { day: string; min: number; weekday: number } => {
  const d = new Date(Date.now() + 19800000);
  return { day: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), weekday: d.getUTCDay() };
};

const key = (kind: string, day: string): string => `groot.rule.${kind}.${day}`;

/** Two standing reminders from the trading rulebook: no expiry-day options, and no overnight positions. It only reminds; nothing is traded. */
export function RulesReminder() {
  const [expiring, setExpiring] = useState<string[]>([]);
  const [, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const load = (): void => {
      void api<View>('/data/expiries')
        .then((v) => live && setExpiring(v.indices.filter((r) => r.options.some((c) => c.expiry === v.today)).map((r) => r.name)))
        .catch(() => undefined);
    };
    load();
    const a = window.setInterval(load, 600000);
    const b = window.setInterval(() => setTick((n) => n + 1), 30000);
    return () => { live = false; window.clearInterval(a); window.clearInterval(b); };
  }, []);
  const { day, min, weekday } = istNow();
  if (weekday === 0 || weekday === 6) return null;
  const items: { kind: string; text: string }[] = [];
  if (expiring.length && min >= 9 * 60 && min <= 15 * 60 + 30) items.push({ kind: 'expiry', text: `Expiry day: ${expiring.join(', ')} options expire today. Your rule: do not trade expiry-day options.` });
  if ((min >= 15 * 60 && min <= 15 * 60 + 30) || (min >= 23 * 60 && min <= 23 * 60 + 55)) items.push({ kind: 'overnight', text: `${min < 16 * 60 ? 'The market closes at 15:30.' : 'The commodity market is about to close.'} Your rule: never carry a position overnight. Close any open position now.` });
  const shown = items.filter((i) => !localStorage.getItem(key(i.kind, day)));
  if (!shown.length) return null;
  return (
    <div className="rules-reminder" role="status">
      {shown.map((i) => (
        <p key={i.kind}>
          <span>{i.text}</span>
          <button type="button" aria-label="Dismiss for today" title="Dismiss for today" onClick={() => { localStorage.setItem(key(i.kind, day), '1'); setTick((n) => n + 1); }}>×</button>
        </p>
      ))}
    </div>
  );
}
