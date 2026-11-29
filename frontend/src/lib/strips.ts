/** What the score and futures strips under a chart say at a time, in words. */
export const futWords = (remark: string): string => remark.replace('SHOT_', 'SHORT_').replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export const scoreWord = (n: number): string => (n >= 4 ? 'strongly bullish' : n > 0.5 ? 'bullish' : n <= -4 ? 'strongly bearish' : n < -0.5 ? 'bearish' : 'neutral');

const hm = (t: string): string => t.slice(-5);

/** the reading at `at` (or the latest) and the time it has read that way since */
export function readingAt<T extends { t: string }>(points: T[], at: string | null, same: (a: T, b: T) => boolean): { point: T; since: string } | null {
  let i = points.length - 1;
  if (at) while (i >= 0 && hm(points[i]!.t) > at) i--;
  if (i < 0) return null;
  const point = points[i]!;
  let j = i;
  while (j > 0 && same(points[j - 1]!, point)) j--;
  return { point, since: hm(points[j]!.t) };
}

/** consecutive points with the same reading, as index ranges: a block wide enough gets its words written on it */
export function runs<T>(points: T[], key: (p: T) => string): { from: number; to: number; key: string }[] {
  const out: { from: number; to: number; key: string }[] = [];
  points.forEach((p, i) => {
    const k = key(p);
    const last = out[out.length - 1];
    if (last && last.key === k) last.to = i;
    else out.push({ from: i, to: i, key: k });
  });
  return out;
}
