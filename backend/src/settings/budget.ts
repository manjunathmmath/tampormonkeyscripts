/** The most one trade may lose, in rupees: the fixed amount from Settings when given, else capital x risk %. 0 = nothing set. */
export function riskBudget(s: { num(k: string): number | null }): number {
  const fixed = s.num('max_loss_per_trade') ?? 0;
  return fixed > 0 ? fixed : ((s.num('margin') ?? 0) * (s.num('risk_pct_per_trade') ?? 0)) / 100;
}
