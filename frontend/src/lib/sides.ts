export interface Group { strength?: number; cap?: number; members?: number }

/**
 * How much of the voting weight leans each way, out of 100. Long minus short is the consensus net,
 * so this is the same reading as the call, split into its two sides. It is agreement, not a chance of winning.
 */
export function sides(groups: Group[] | undefined): { long: number; short: number; neither: number } | null {
  let total = 0, up = 0, dn = 0;
  for (const g of groups ?? []) {
    if (!g.members || !g.cap || g.strength == null) continue;
    total += g.cap;
    if (g.strength > 0) up += g.strength * g.cap;
    else dn -= g.strength * g.cap;
  }
  if (!total) return null;
  const long = Math.round((up / total) * 100);
  const short = Math.min(100 - long, Math.round((dn / total) * 100));
  return { long, short, neither: 100 - long - short };
}
