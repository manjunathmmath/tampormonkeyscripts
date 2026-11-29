/**
 * What is happening at one strike, in words. It explains the labels and score the server already worked out (open interest change with the option's
 * volume flow), so the story never disagrees with the rest of the app. Inferred, not known: every contract has both a buyer and a seller.
 */
import type { OiStrikeView } from '../api';

const num = (v: string | number | null | undefined): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '0').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const sg = (n: number): string => `${n > 0 ? '+' : ''}${n}`;

export type Lean = 'Bullish' | 'Bearish' | 'Mixed' | 'No clear read';
export interface SideStory { side: 'Calls' | 'Puts'; action: string; facts: string; meaning: string; lean: -1 | 0 | 1; weak: string[] }
export interface StrikeStory { strike: string; where: string; lean: Lean; summary: string; sides: SideStory[]; notes: string[] }

const ACTIONS: Record<string, { action: string; meaning: string; lean: -1 | 1 }> = {
  'CE WRITE': { action: 'Call writing', meaning: 'Sellers are adding calls: they expect price to stay below this strike (resistance).', lean: -1 },
  'CE BUY': { action: 'Call buying', meaning: 'Buyers are adding calls: they expect price to rise.', lean: 1 },
  'CE COV': { action: 'Call short covering', meaning: 'Call sellers are buying back: resistance here is weakening.', lean: 1 },
  'CE UNWIND': { action: 'Call long unwinding', meaning: 'Call buyers are leaving: less hope of a rise.', lean: -1 },
  'PE WRITE': { action: 'Put writing', meaning: 'Sellers are adding puts: they expect price to stay above this strike (support).', lean: 1 },
  'PE BUY': { action: 'Put buying', meaning: 'Buyers are adding puts: they expect price to fall, or are hedging.', lean: -1 },
  'PE COV': { action: 'Put short covering', meaning: 'Put sellers are buying back: support here is weakening.', lean: -1 },
  'PE UNWIND': { action: 'Put long unwinding', meaning: 'Put buyers are leaving: less fear of a fall.', lean: 1 },
};

export function strikeStory(row: OiStrikeView, rows: OiStrikeView[]): StrikeStory {
  const k = num(row.strike);
  const atm = rows.find((r) => r.atm);
  const spot = atm ? num(atm.strike) : null;
  const where = row.atm ? 'at the money (nearest the price)' : spot == null ? '' : k > spot ? 'above the price' : 'below the price';
  const maxChg = Math.max(...rows.flatMap((r) => [Math.abs(num(r.chgCE)), Math.abs(num(r.chgPE))]), 0);
  const maxCe = Math.max(...rows.map((r) => num(r.oiCE)), 0);
  const maxPe = Math.max(...rows.map((r) => num(r.oiPE)), 0);

  const side = (name: 'Calls' | 'Puts'): SideStory => {
    const ce = name === 'Calls';
    const chg = num(ce ? row.chgCE : row.chgPE);
    const obv = ce ? row.obvCE : row.obvPE;
    const a = ACTIONS[ce ? row.ceLabel : row.peLabel];
    const flow = obv == null || obv === 0 ? 'volume flow flat' : obv > 0 ? 'volume flow up (the option traded mostly on rising prices)' : 'volume flow down (the option traded mostly on falling prices)';
    const weak: string[] = [];
    if (spot != null && !row.atm && (ce ? k < spot : k > spot)) weak.push('in the money, so it counts half');
    if (maxChg && Math.abs(chg) < maxChg * 0.1) weak.push('a very small change next to other strikes');
    if (obv == null || obv === 0) weak.push('no volume flow to confirm it');
    return {
      side: name,
      action: a?.action ?? 'No clear activity',
      facts: `Open interest ${chg === 0 ? 'unchanged' : `${chg > 0 ? 'up' : 'down'} ${sg(chg)}`} today (total ${num(ce ? row.oiCE : row.oiPE)}), ${flow}.`,
      meaning: a?.meaning ?? 'Too little happened to name it.',
      lean: a?.lean ?? 0,
      weak,
    };
  };
  const sides = [side('Calls'), side('Puts')];
  const score = row.score;
  const [c, p] = sides as [SideStory, SideStory];
  const opposed = c.lean * p.lean < 0;
  const lean: Lean = !c.lean && !p.lean ? 'No clear read' : Math.abs(score) < 0.5 ? 'Mixed' : score > 0 ? 'Bullish' : 'Bearish';
  const word = (l: number): string => (l > 0 ? 'bullish' : l < 0 ? 'bearish' : 'neutral');
  const summary =
    lean === 'No clear read' ? 'Nothing here is clear enough to read.'
    : lean === 'Mixed' ? (opposed ? `Calls read ${word(c.lean)} and puts read ${word(p.lean)}; they roughly cancel out. Do not use this strike for direction.` : 'The signals are too weak to lean either way.')
    : opposed ? `${lean} on balance: calls read ${word(c.lean)} and puts read ${word(p.lean)}, and the ${score > 0 === c.lean > 0 ? 'call' : 'put'} side counts for more. A weak read.`
    : `${lean}: ${[c, p].filter((x) => x.lean).map((x) => x.action.toLowerCase()).join(' and ')}.`;

  const notes: string[] = [];
  const nCe = num(row.oiCE);
  const nPe = num(row.oiPE);
  if (maxCe && nCe === maxCe) notes.push(spot != null && k < spot ? 'Biggest call open interest on screen, but price is already above it.' : 'Biggest call open interest on screen: the main call wall (possible resistance).');
  if (maxPe && nPe === maxPe) notes.push(spot != null && k > spot ? 'Biggest put open interest on screen, but price is already below it.' : 'Biggest put open interest on screen: the main put wall (possible support).');
  if (spot != null && !row.atm) {
    if (k > spot && p.lean > 0 && num(row.chgPE) > 0) notes.push('Puts above the price are in the money: do not read them as support.');
    if (k < spot && c.lean < 0 && num(row.chgCE) > 0) notes.push('Calls below the price are in the money: do not read them as resistance.');
  }
  for (const [x, iv] of [[c, row.ivCE], [p, row.ivPE]] as const) if (iv != null) notes.push(`${x.side} implied volatility now ${iv.toFixed(1)}%.`);
  return { strike: row.strike, where, lean, summary, sides, notes };
}
