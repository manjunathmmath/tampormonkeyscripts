/**
 * The plain-language reading of the "Now" dashboard: one line for the market, why each instrument has its call and what would change it, and which stocks move
 * an index. It words numbers the app already computed; it scores nothing itself.
 */
export interface Headline { tone: 'up' | 'dn' | 'flat'; title: string; note: string }

/** `changes` = today's % change of the main indices; `up` / `down` = F&O stocks against their previous close */
export function marketHeadline(changes: number[], up: number, down: number): Headline {
  if (!changes.length) return { tone: 'flat', title: 'Reading the market…', note: '' };
  const avg = changes.reduce((a, b) => a + b, 0) / changes.length;
  const total = up + down;
  const share = total ? up / total : null;
  const breadth = share == null ? '' : `${up} stocks up, ${down} down`;
  if (avg >= 0.25) {
    return share != null && share < 0.5 ? { tone: 'flat', title: 'Indices up, most stocks are not', note: `${breadth}: a few large names are doing the lifting.` } : { tone: 'up', title: avg >= 0.75 ? 'Strongly up' : 'Up', note: breadth };
  }
  if (avg <= -0.25) {
    return share != null && share > 0.5 ? { tone: 'flat', title: 'Indices down, most stocks are not', note: `${breadth}: a few large names are pulling down.` } : { tone: 'dn', title: avg <= -0.75 ? 'Strongly down' : 'Down', note: breadth };
  }
  return { tone: 'flat', title: 'Flat, no clear side', note: breadth };
}

export interface Level { price: number; strength: number }

/** the nearest zone above and below the price, preferring one with at least two reasons behind it */
export function nearLevels(zones: Level[], price: number): { res: number | null; sup: number | null } {
  const pick = (list: Level[]): number | null => (list.find((z) => z.strength >= 2) ?? list[0])?.price ?? null;
  return {
    res: pick(zones.filter((z) => z.price > price).sort((a, b) => a.price - b.price)),
    sup: pick(zones.filter((z) => z.price <= price).sort((a, b) => b.price - a.price)),
  };
}

const GROUPS: Record<string, string> = { zone: '9:15 zone', trend: 'price against its levels', futures: 'futures', options: 'option writing', orderflow: 'order flow', curve: 'futures curve' };

export function whyLines(families: { name: string; dir: number }[]): { up: string; dn: string } {
  const of = (d: number): string => families.filter((f) => Math.sign(f.dir) === d).map((f) => GROUPS[f.name] ?? f.name).join(', ');
  return { up: of(1), dn: of(-1) };
}

export interface ChangeIn {
  call: string;
  band: { lo: number; hi: number; broken: unknown } | null;
  res: number | null;
  sup: number | null;
  stop: number | null;
}

/** what price would have to do for the picture to change */
export function whatChanges(i: ChangeIn, f: (n: number) => string): string {
  if (/dead zone/i.test(i.call) && i.band && !i.band.broken) return `A 5-minute close above ${f(i.band.hi)} or below ${f(i.band.lo)}.`;
  if (/LONG/.test(i.call)) {
    const wrong = i.stop ?? i.sup;
    return wrong != null ? `The long view is wrong below ${f(wrong)}.` : 'No level to judge it by yet.';
  }
  if (/SHORT/.test(i.call)) {
    const wrong = i.stop ?? i.res;
    return wrong != null ? `The short view is wrong above ${f(wrong)}.` : 'No level to judge it by yet.';
  }
  if (i.res != null && i.sup != null) return `A break above ${f(i.res)} or below ${f(i.sup)}.`;
  return 'Waiting for the signals to agree.';
}

export interface Mover { name: string; points: number; pct: number }

/** each stock's share of the index's move today, in index points (weight × its change × the index's previous close) */
export function movers(weights: Record<string, number>, rows: { name: string; ltp: number; prev: number | null }[], indexPrev: number, n = 4): { up: Mover[]; dn: Mover[] } {
  const by = new Map(rows.map((r) => [r.name, r]));
  const all = Object.entries(weights).flatMap(([name, w]): Mover[] => {
    const r = by.get(name);
    if (!r?.prev) return [];
    const pct = ((r.ltp - r.prev) / r.prev) * 100;
    return [{ name, pct, points: (w / 100) * (pct / 100) * indexPrev }];
  });
  return {
    up: all.filter((m) => m.points > 0).sort((a, b) => b.points - a.points).slice(0, n),
    dn: all.filter((m) => m.points < 0).sort((a, b) => a.points - b.points).slice(0, n),
  };
}

export interface Agreement { tone: 'up' | 'dn' | 'flat'; text: string }

/** Does the market-wide score point the same way as the indices' own calls? Only when they agree is there a side. */
export function marketAgreement(signal: string, calls: { name: string; call: string }[]): Agreement {
  const sideOf = (s: string): -1 | 0 | 1 => (/BUY|LONG/.test(s) ? 1 : /SELL|SHORT/.test(s) ? -1 : 0);
  const market = /WAIT|SIDEWAYS|NO TRADE/.test(signal) ? 0 : sideOf(signal);
  const known = calls.filter((c) => c.call);
  if (!known.length) return { tone: 'flat', text: 'Reading the index calls…' };
  const withIt = known.filter((c) => market !== 0 && sideOf(c.call) === market);
  const against = known.filter((c) => market !== 0 && sideOf(c.call) === -market);
  const names = (l: { name: string }[]): string => l.map((c) => c.name).join(', ');
  const word = market > 0 ? 'up' : 'down';
  if (/NO TRADE/.test(signal)) {
    const sided = known.filter((c) => sideOf(c.call) !== 0);
    return { tone: 'flat', text: `No new trade: the market guard is on (reason below)${sided.length ? `, even though ${names(sided)} still show a direction. Do not chase` : ''}.` };
  }
  if (market === 0) {
    const sided = known.filter((c) => sideOf(c.call) !== 0);
    return { tone: 'flat', text: sided.length ? `The market score gives no side, so ${names(sided)} would be going it alone. Smaller size or wait.` : 'Neither the market score nor the indices give a side. Wait.' };
  }
  if (against.length) return { tone: 'flat', text: `Conflict: the market score points ${word} but ${names(against)} points the other way. Wait for them to agree.` };
  if (withIt.length === known.length) return { tone: market > 0 ? 'up' : 'dn', text: `Everything agrees: the market score and all ${known.length} indices point ${word}.` };
  if (withIt.length) return { tone: market > 0 ? 'up' : 'dn', text: `The market score points ${word}, with ${names(withIt)}. The rest are waiting.` };
  return { tone: 'flat', text: `The market score points ${word} but no index confirms it yet. Wait.` };
}
