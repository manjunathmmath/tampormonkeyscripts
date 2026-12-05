/**
 * The quick screen behind the Plan board: which 9:15 breakout stocks are worth building a full plan for. Prices only. Stocks that closed their 9:15
 * candle between the levels (B/W) are left out. A rule of thumb, not tested.
 */

export interface ScreenIn { name: string; ltp: number; open: number; prevClose: number; volume: number; zone: string }
export interface ScreenPick { name: string; zone: string; dir: 1 | -1; points: number; changePct: number; relPct: number; turnover: number }

export const BOARD_SIZE = 20;
/** shares traded so far, in rupees, below which a stock is too thin */
export const MIN_TURNOVER = 5e7;

const ZONE: Record<string, number> = { AST: 2, ASO: 1, BSO: -1, BST: -2 };
const r2 = (n: number): number => Math.round(n * 100) / 100;

export function scoreStock(i: ScreenIn, niftyPct: number): ScreenPick | null {
  const z = ZONE[i.zone];
  if (!z) return null;
  const changePct = i.prevClose ? ((i.ltp - i.prevClose) / i.prevClose) * 100 : 0;
  const relPct = changePct - niftyPct;
  const rel = Math.abs(relPct) >= 1.2 ? 2 * Math.sign(relPct) : Math.abs(relPct) >= 0.5 ? Math.sign(relPct) : 0;
  const vsOpen = i.open ? (i.ltp > i.open * 1.001 ? 1 : i.ltp < i.open * 0.999 ? -1 : 0) : 0;
  const points = z + rel + vsOpen;
  // the side is the 9:15 side; a stock now working against it scores low
  return { name: i.name, zone: i.zone, dir: z > 0 ? 1 : -1, points, changePct: r2(changePct), relPct: r2(relPct), turnover: i.volume * i.ltp };
}

/** the strongest on each side, half each; a short side leaves its places to the other. `rest` is every other breakout stock, to add by hand. */
export function pickBoard(all: ScreenPick[], size = BOARD_SIZE): { picks: ScreenPick[]; rest: ScreenPick[] } {
  const side = (d: 1 | -1): ScreenPick[] => all.filter((x) => x.dir === d && x.points * d > 0 && x.turnover >= MIN_TURNOVER).sort((a, b) => b.points * d - a.points * d || b.turnover - a.turnover);
  const up = side(1);
  const dn = side(-1);
  const half = Math.ceil(size / 2);
  const nUp = Math.min(up.length, Math.max(half, size - dn.length));
  const picks = [...up.slice(0, nUp), ...dn.slice(0, size - nUp)];
  const taken = new Set(picks.map((x) => x.name));
  return { picks, rest: all.filter((x) => !taken.has(x.name)).sort((a, b) => a.name.localeCompare(b.name)) };
}
