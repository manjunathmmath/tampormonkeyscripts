/** How many whole units (lots or shares) keep the loss at the stop inside a budget: per unit the loss is the stop distance times the multiplier. */
export function sizeFor(budget: number, entry: number, stop: number, multiplier: number): { units: number; risk: number; value: number } {
  const per = Math.abs(entry - stop) * multiplier;
  const units = per > 0 ? Math.floor(budget / per) : 0;
  return { units, risk: units * per, value: units * multiplier * entry };
}
