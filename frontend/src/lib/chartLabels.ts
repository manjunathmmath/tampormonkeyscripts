// Thins the price labels on a chart so they can be read: lines at nearly the same height share one label ("Prev close +2"),
// and a narrow chart shows fewer. The lines themselves are all still drawn.
export interface Label { y: number; title: string; color: string }

const PLAN = /^(ENTRY|EXIT|TARGET) /;
const REACH = /^[▲▼] /;
const rank = (t: string): number => (PLAN.test(t) ? 0 : REACH.test(t) ? 1 : 2);
const CLOSE_PX = 18;

export function thinLabels<T extends Label>(items: T[], lastY: number | null, narrow: boolean, short: boolean): (T & { all: string[] })[] {
  const groups: { lead: T; all: string[] }[] = [];
  // the most important first, so a group is named after it
  for (const it of [...items].sort((a, b) => rank(a.title) - rank(b.title))) {
    const near = PLAN.test(it.title) ? undefined : groups.find((g) => Math.abs(g.lead.y - it.y) < CLOSE_PX);
    if (near) near.all.push(it.title);
    else groups.push({ lead: it, all: [it.title] });
  }
  const cap = narrow || short ? 7 : 11;
  const must = groups.filter((g) => PLAN.test(g.lead.title));
  let rest = groups.filter((g) => !PLAN.test(g.lead.title));
  if (lastY != null) rest = rest.sort((a, b) => Math.abs(a.lead.y - lastY) - Math.abs(b.lead.y - lastY)).slice(0, Math.max(3, cap - must.length));
  return [...must, ...rest]
    .map(({ lead, all }) => {
      // a narrow chart drops the "reach" figure from named lines; the plain ▲▼ lines are nothing without it
      const title = narrow && !REACH.test(lead.title) ? lead.title.replace(/ · \d+% reach(, (\d+% turn|turn \d+\/8 recorded))?/, '') : lead.title;
      return { ...lead, title: all.length > 1 ? `${title} +${all.length - 1}` : title, all };
    })
    .sort((a, b) => a.y - b.y);
}
