/**
 * What one cell of the OI movie is saying: open interest at a strike at a time. The movie has open interest only, so it can say positions were added or
 * closed, and what that does to a wall, but not who started the trade (writing or buying): that needs the option's price flow (the Bars view).
 */
export interface MovieData { times: string[]; spot: number[]; strikes: number[]; ce: number[][]; pe: number[][]; prevCe: number[]; prevPe: number[]; unit: string }
export interface MovieSide { side: 'Calls' | 'Puts'; total: number; today: number; recent: number; counts: boolean; text: string }
export interface MovieStory { strike: number; time: string; price: number; where: 'above' | 'below'; summary: string; sides: MovieSide[]; recentFrom: string }

/** candles looked back for "lately": 30 minutes */
export const RECENT = 6;
const r2 = (n: number): number => Math.round(n * 100) / 100;

export function movieStory(m: MovieData, k: number, i: number): MovieStory {
  const strike = m.strikes[k]!;
  const price = m.spot[i]!;
  const where = strike > price ? 'above' : 'below';
  const from = Math.max(0, i - RECENT);
  const side = (name: 'Calls' | 'Puts'): MovieSide => {
    const grid = name === 'Calls' ? m.ce : m.pe;
    const total = grid[k]![i]!;
    const today = r2(total - (name === 'Calls' ? m.prevCe[k]! : m.prevPe[k]!));
    const recent = r2(total - grid[k]![from]!);
    // the side that can act as a wall: calls above the price, puts below it
    const counts = name === 'Calls' ? where === 'above' : where === 'below';
    const wall = name === 'Calls' ? 'resistance' : 'support';
    // a change under 2% of the strike's open interest is not called a change
    const moved = (n: number): -1 | 0 | 1 => (Math.abs(n) < Math.max(Math.abs(total) * 0.02, 0.01) ? 0 : n > 0 ? 1 : -1);
    const d = moved(today);
    const l = moved(recent);
    const base = !counts ? 'In the money here, so it is not a wall.'
      : d > 0 ? `Positions added today: the ${wall} has been built up.`
      : d < 0 ? `Positions closed today: the ${wall} is weaker than yesterday.`
      : `Little change today.`;
    const lately = !counts || !l ? '' : l > 0 ? ' Still building in the last stretch.' : d > 0 ? ' But it has started to come off lately.' : ' Still coming off lately.';
    return { side: name, total, today, recent, counts, text: base + lately };
  };
  const sides = [side('Calls'), side('Puts')];
  const wall = sides.find((s) => s.counts)!;
  const name = wall.side === 'Calls' ? 'resistance' : 'support';
  const biggest = wall.total === Math.max(...(wall.side === 'Calls' ? m.ce : m.pe).filter((_, x) => (wall.side === 'Calls' ? m.strikes[x]! > price : m.strikes[x]! <= price)).map((row) => row[i]!));
  const trend = wall.recent > 0 && wall.today > 0 ? 'strengthening' : wall.today < 0 || wall.recent < 0 ? 'weakening' : 'steady';
  const summary = `${strike} is ${where} the price: possible ${name}, ${trend}${biggest ? `, and the largest ${wall.side === 'Calls' ? 'call' : 'put'} position on that side` : ''}.`;
  return { strike, time: m.times[i]!, price, where, summary, sides, recentFrom: m.times[from]! };
}
