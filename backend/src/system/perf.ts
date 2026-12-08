/** What the screens ask the server, and how long each answer takes: a short window of recent requests per route. */
export interface RouteStat { route: string; calls: number; perMinute: number; avgMs: number; maxMs: number; totalSeconds: number }

export class RequestStats {
  private rows = new Map<string, { t: number; ms: number }[]>();
  constructor(private readonly windowMs = 15 * 60_000, private readonly now: () => number = Date.now) {}

  record(route: string, ms: number): void {
    const t = this.now();
    let list = this.rows.get(route);
    if (!list) this.rows.set(route, (list = []));
    list.push({ t, ms });
    const cut = t - this.windowMs;
    while (list.length && list[0]!.t < cut) list.shift();
    // a runaway route cannot grow without bound
    if (list.length > 5000) list.splice(0, list.length - 5000);
  }

  snapshot(): { windowMinutes: number; total: number; routes: RouteStat[] } {
    const cut = this.now() - this.windowMs;
    const routes: RouteStat[] = [];
    let total = 0;
    for (const [route, all] of this.rows) {
      const list = all.filter((x) => x.t >= cut);
      if (!list.length) continue;
      const sum = list.reduce((s, x) => s + x.ms, 0);
      total += list.length;
      routes.push({
        route,
        calls: list.length,
        perMinute: Math.round((list.length / (this.windowMs / 60_000)) * 10) / 10,
        avgMs: Math.round(sum / list.length),
        maxMs: Math.round(Math.max(...list.map((x) => x.ms))),
        totalSeconds: Math.round(sum / 100) / 10,
      });
    }
    routes.sort((a, b) => b.totalSeconds - a.totalSeconds);
    return { windowMinutes: this.windowMs / 60_000, total, routes: routes.slice(0, 40) };
  }
}
