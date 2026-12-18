import type { Stance } from './stance';

export interface ExplainIn {
  label: string;
  stance: Stance | null;
  families: { name: string; dir: number }[];
  score: number | null;
  price: number | null;
  plan: { long: boolean; entryPx: number; stop: number; t1: number | null; t2: number | null } | null;
  answer: { title: string; text: string; checks: { ok: boolean; label: string; text: string }[] } | null;
  deadZone: boolean;
}
export interface Part { h: string; lines: string[] }

const f = (n: number): string => n.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(n) < 1000 ? 1 : 0 });

/** What is happening on one chart, in plain sentences, from the numbers the chart already has. A reading of the rules, not advice. */
export function explain(i: ExplainIn): Part[] {
  const out: Part[] = [];
  const st = i.stance;
  const up = i.families.filter((g) => g.dir > 0).map((g) => g.name);
  const dn = i.families.filter((g) => g.dir < 0).map((g) => g.name);
  const flat = i.families.filter((g) => g.dir === 0).map((g) => g.name);
  const lean: string[] = [];
  if (st) lean.push(`${i.label} reads ${st.label}. ${st.hint}`);
  if (i.score != null) lean.push(`The day's score is ${i.score > 0 ? '+' : ''}${i.score.toFixed(1)}: ${Math.abs(i.score) >= 4 ? 'strongly' : Math.abs(i.score) >= 1.5 ? 'moderately' : 'barely'} ${i.score > 0 ? 'bullish' : i.score < 0 ? 'bearish' : 'neutral'}.`);
  out.push({ h: 'Where it leans', lines: lean });
  const who: string[] = [];
  if (up.length) who.push(`Pointing up: ${up.join(', ')}.`);
  if (dn.length) who.push(`Pointing down: ${dn.join(', ')}.`);
  if (flat.length) who.push(`Saying nothing clear: ${flat.join(', ')}.`);
  if (who.length) out.push({ h: 'Which signals say it', lines: who });
  if (i.deadZone) out.push({ h: 'Dead zone', lines: ['Price is inside the dead zone, where the signals are too weak to trust a move. Wait for a 5-minute candle to close outside it.'] });
  const p = i.plan;
  if (p && i.price != null) {
    const dir = p.long ? 1 : -1;
    const away = (i.price - p.entryPx) * dir;
    const pl = [`The plan is a ${p.long ? 'buy' : 'sell'} near ${f(p.entryPx)}, stop ${f(p.stop)}${p.t1 ? `, target ${f(p.t1)}` : ''}${p.t2 ? ` then ${f(p.t2)}` : ''}.`];
    if ((i.price - p.stop) * dir <= 0) pl.push(`Price (${f(i.price)}) is past the stop, so this plan no longer holds.`);
    else if (p.t1 != null && (i.price - p.t1) * dir >= 0) pl.push(`Price (${f(i.price)}) has already passed target 1. Do not chase it.`);
    else if (Math.abs(away) < Math.abs(p.entryPx - p.stop) * 0.25) pl.push(`Price (${f(i.price)}) is at the entry now.`);
    else if (away > 0) pl.push(`Price (${f(i.price)}) is ${f(away)} points ${p.long ? 'above' : 'below'} the entry. It has to come ${p.long ? 'back down' : 'back up'} first.`);
    else pl.push(`Price (${f(i.price)}) is ${f(-away)} points ${p.long ? 'below' : 'above'} the entry, on the wrong side of it.`);
    out.push({ h: 'The plan', lines: pl });
    out.push({ h: 'The percentages on the plan lines', lines: ['EXIT, TARGET 1 and TARGET 2 show how often, on past days, price reached that distance first: the stop for EXIT, the target for the others, both counted from the entry.', 'ENTRY odds GOOD / EVEN / WEAK says whether those distances made or lost money on average, after a rough cost. LONG SHOT means they made money on average but reached the target less than 3 times in 10, so most tries lose.', 'ENTRY "no target" means the plan found no level to aim for, so nothing can be counted.', 'They count distances only, not today\u2019s signals, so they are not the chance that this plan wins.'] });
  } else out.push({ h: 'The plan', lines: ['There is no trade plan yet. One appears when the option chain is loaded and the signals lean clearly one way.'] });
  if (i.answer) {
    out.push({ h: 'Should I enter now?', lines: [`${i.answer.title}. ${i.answer.text}`, ...i.answer.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}: ${c.text}`)] });
  }
  return out;
}
