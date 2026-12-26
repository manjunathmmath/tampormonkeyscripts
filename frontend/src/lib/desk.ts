/** the nearest strong-enough zone above and below the price */
export function nearestZones<Z extends { price: number; strength: number }>(zones: Z[], spot: number): { above: Z | null; below: Z | null } {
  const strong = zones.filter((z) => z.strength >= 2);
  return {
    above: strong.filter((z) => z.price > spot).sort((a, b) => a.price - b.price)[0] ?? null,
    below: strong.filter((z) => z.price <= spot).sort((a, b) => b.price - a.price)[0] ?? null,
  };
}
