/** Volume at price over 30 bins, with the point of control and the 70% value area (the same method the server uses). An index has no volume, so each candle counts once: time at price. */
export interface Profile { lo: number; bin: number; vol: number[]; poc: number; vah: number; val: number; byTime: boolean }
type C = readonly (string | number | undefined)[];
const BINS = 30;

export function profileOf(candles: readonly C[]): Profile | null {
  if (candles.length < 2) return null;
  const lo = Math.min(...candles.map((c) => Number(c[3])));
  const hi = Math.max(...candles.map((c) => Number(c[2])));
  if (!(hi > lo)) return null;
  const byTime = !candles.some((c) => Number(c[5]) > 0);
  const bin = (hi - lo) / BINS;
  const at = (p: number): number => Math.max(0, Math.min(BINS - 1, Math.floor((p - lo) / bin)));
  const vol = new Array<number>(BINS).fill(0);
  for (const c of candles) {
    const v = byTime ? 1 : Number(c[5]) || 0;
    const a = at(Number(c[3]));
    const b = Math.max(a, at(Number(c[2])));
    for (let i = a; i <= b; i++) vol[i]! += v / (b - a + 1);
  }
  const total = vol.reduce((a, b) => a + b, 0);
  const top = vol.indexOf(Math.max(...vol));
  let a = top;
  let b = top;
  let got = vol[top]!;
  while (got < total * 0.7 && (a > 0 || b < BINS - 1)) {
    const below = a > 0 ? vol[a - 1]! : -1;
    const above = b < BINS - 1 ? vol[b + 1]! : -1;
    if (above >= below) got += vol[++b]!;
    else got += vol[--a]!;
  }
  return { lo, bin, vol, poc: lo + (top + 0.5) * bin, vah: lo + (b + 1) * bin, val: lo + a * bin, byTime };
}

/** the running average price of the day, weighted by volume where there is any */
export function vwapOf(candles: readonly C[]): number[] {
  const byTime = !candles.some((c) => Number(c[5]) > 0);
  let pv = 0;
  let v = 0;
  return candles.map((c) => {
    const w = byTime ? 1 : Number(c[5]) || 0;
    const tp = (Number(c[2]) + Number(c[3]) + Number(c[4])) / 3;
    pv += tp * w;
    v += w;
    return v ? pv / v : tp;
  });
}
