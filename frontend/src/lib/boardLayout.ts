/** The order of "My board" and which blocks are on it, kept in this browser. */
export interface Layout { order: string[]; on: string[] }

const KEY = 'groot.dash.board';

/** a saved layout made to fit the blocks that exist now: unknown ones dropped, new ones added at the end, switched off */
export function fitLayout(saved: unknown, ids: string[], first: string[]): Layout {
  const s = saved as Partial<Layout> | null;
  if (!s || !Array.isArray(s.order) || !Array.isArray(s.on)) return { order: [...first, ...ids.filter((x) => !first.includes(x))], on: [...first] };
  const order = [...new Set(s.order.filter((x) => ids.includes(x)))];
  return { order: [...order, ...ids.filter((x) => !order.includes(x))], on: s.on.filter((x) => ids.includes(x)) };
}

export function moveBlock(l: Layout, id: string, by: 1 | -1): Layout {
  const i = l.order.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= l.order.length) return l;
  const order = [...l.order];
  [order[i], order[j]] = [order[j]!, order[i]!];
  return { ...l, order };
}

export function readLayout(ids: string[], first: string[]): Layout {
  try {
    return fitLayout(JSON.parse(localStorage.getItem(KEY) ?? 'null'), ids, first);
  } catch {
    return fitLayout(null, ids, first);
  }
}

export function saveLayout(l: Layout): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* not remembered */
  }
}
