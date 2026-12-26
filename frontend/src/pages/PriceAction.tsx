import { useState } from 'react';
import { api, history, universe, type ScanState } from '../api';
import { asOfQuery, getSnapshot, nf, signed, tone, tradingDayNow, dayFor } from '../lib/format';
import { useOnDemand } from '../lib/refresh';

interface Lv { vixu?: number | null; vixl?: number | null; open: number; aso: number | null; ast: number | null; bso: number | null; bst: number | null }
interface Bar { o: number; h: number; l: number; c: number }
interface Tile { name: string; token: number; bars: Bar[]; prev: number | null; ltp: number | null; lv: Lv | null }

const NAMES = ['GIFT NIFTY', 'NIFTY 50', 'NIFTY BANK', 'SENSEX', 'HDFCBANK', 'RELIANCE', 'ICICIBANK', 'CRUDEOILM', 'GOLDM', 'SILVERM'];
const COMMODITY = new Set(['CRUDEOILM', 'GOLDM', 'SILVERM']);
const STOCKS = new Set(['HDFCBANK', 'RELIANCE', 'ICICIBANK']);
const GROUPS: [string, (n: string) => boolean][] = [
  ['Indices', (n) => !STOCKS.has(n) && !COMMODITY.has(n)],
  ['Heavyweights', (n) => STOCKS.has(n)],
  ['Commodities', (n) => COMMODITY.has(n)],
];
const SHORT: Record<string, string> = { 'NIFTY BANK': 'BANK NIFTY', HDFCBANK: 'HDFC BANK', ICICIBANK: 'ICICI BANK', CRUDEOILM: 'CRUDE OIL' };
/** a session is 75 five-minute candles on NSE and 177 on MCX: the chart keeps that room, so the morning does not stretch */
const room = (name: string): number => (COMMODITY.has(name) ? 177 : 75);

type Kind = 'vix' | 'up' | 'open' | 'dn' | 'ltp' | 'first';
interface Rung { label: string; v: number; kind: Kind }

/** every level and the price, highest first: read down the list to see where price sits */
export function ladder(t: { name: string; ltp: number | null; bars: { c: number }[]; lv: Lv | null }): Rung[] {
  const lv = t.lv;
  const rows: [string, number | null | undefined, Kind][] = [
    ['LTP', t.ltp, 'ltp'],
    ['VIXU', lv?.vixu, 'vix'], ['AST', lv?.ast, 'up'], ['ASO', lv?.aso, 'up'], ['OPEN', lv?.open, 'open'], ['BSO', lv?.bso, 'dn'], ['BST', lv?.bst, 'dn'], ['VIXL', lv?.vixl, 'vix'],
    // the pre-market future is read against where its first candle closed
    ['9:15', t.name === 'GIFT NIFTY' ? t.bars[0]?.c : null, 'first'],
  ];
  return rows.flatMap(([label, v, kind]) => (v == null || !Number.isFinite(v) ? [] : [{ label, v, kind }])).sort((a, b) => b.v - a.v);
}

/** where price is against the 9:15 levels, in words */
export function standing(ltp: number | null, lv: Lv | null): { text: string; t: string } {
  if (ltp == null || !lv) return { text: 'No levels', t: 'flat' };
  if (lv.vixu != null && ltp >= lv.vixu) return { text: 'Past the day range (up)', t: 'up' };
  if (lv.vixl != null && ltp <= lv.vixl) return { text: 'Past the day range (down)', t: 'dn' };
  if (lv.ast != null && ltp >= lv.ast) return { text: 'Above AST', t: 'up' };
  if (lv.aso != null && ltp >= lv.aso) return { text: 'Above ASO', t: 'up' };
  if (lv.bst != null && ltp <= lv.bst) return { text: 'Below BST', t: 'dn' };
  if (lv.bso != null && ltp <= lv.bso) return { text: 'Below BSO', t: 'dn' };
  return { text: 'Between BSO and ASO', t: 'flat' };
}

const LINE: Record<Kind, string> = { vix: 'var(--accent)', up: 'var(--up)', open: 'var(--warn)', dn: 'var(--dn)', ltp: 'var(--text)', first: 'var(--warn)' };

/** the levels just above and just below the price */
export function nearest(rungs: Rung[], ltp: number | null): { above: Rung | null; below: Rung | null } {
  if (ltp == null) return { above: null, below: null };
  const levels = rungs.filter((r) => r.kind !== 'ltp');
  return { above: [...levels].reverse().find((r) => r.v > ltp) ?? null, below: levels.find((r) => r.v <= ltp) ?? null };
}

/** The day's candles on a soft ground, with the levels near them drawn faintly and named at the right edge. */
function MiniChart({ t }: { t: Tile }) {
  const W = 240;
  const H = 116;
  if (t.bars.length < 1) return <div className="pt-chart empty">Waiting for candles</div>;
  const top = Math.max(...t.bars.map((b) => b.h));
  const bot = Math.min(...t.bars.map((b) => b.l));
  const levels = ladder(t).filter((r) => r.kind !== 'ltp' && r.kind !== 'first');
  // levels close to the day's range set the scale, so the candles stay readable
  const pad = Math.max((top - bot) * 0.45, top * 0.0015);
  const near = levels.filter((r) => r.v <= top + pad && r.v >= bot - pad);
  const hi = Math.max(top, ...near.map((r) => r.v));
  const lo = Math.min(bot, ...near.map((r) => r.v));
  const y = (v: number): number => 8 + (1 - (v - lo) / (hi - lo || 1)) * (H - 16);
  const step = W / Math.max(t.bars.length, Math.min(room(t.name), Math.max(34, t.bars.length)));
  const w = Math.max(1, step * 0.62);
  let used = -20;
  return (
    <div className="pt-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${t.name}, today's candles`}>
        {near.map((r) => <line key={r.label} x1="0" x2={W} y1={y(r.v)} y2={y(r.v)} stroke={LINE[r.kind]} strokeWidth="1" strokeDasharray="3 4" opacity="0.45" vectorEffect="non-scaling-stroke" />)}
        {t.bars.map((b, i) => {
          const x = i * step + step / 2;
          const color = b.c >= b.o ? 'var(--up)' : 'var(--dn)';
          return (
            <g key={i}>
              <line x1={x} x2={x} y1={y(b.h)} y2={y(b.l)} stroke={color} strokeWidth="1" opacity="0.7" vectorEffect="non-scaling-stroke" />
              <rect x={x - w / 2} y={y(Math.max(b.o, b.c))} width={w} height={Math.max(1.2, Math.abs(y(b.o) - y(b.c)))} rx="0.6" fill={color} />
            </g>
          );
        })}
      </svg>
      {near.map((r) => {
        const at = y(r.v);
        // two names on top of each other help nobody
        if (at - used < 11) return null;
        used = at;
        return <span key={r.label} className={`pt-tag ${r.kind}`} style={{ top: `${(at / H) * 100}%` }} title={nf(r.v)}>{r.label}</span>;
      })}
    </div>
  );
}

/** One line from BST to AST with the price on it: how far along the day has gone. */
function Rail({ t }: { t: Tile }) {
  const lv = t.lv;
  if (!lv || t.ltp == null || lv.aso == null || lv.bso == null) return <div className="pt-rail none">No 9:15 levels yet</div>;
  const marks: [string, number, Kind][] = ([['BST', lv.bst, 'dn'], ['BSO', lv.bso, 'dn'], ['Open', lv.open, 'open'], ['ASO', lv.aso, 'up'], ['AST', lv.ast, 'up']] as [string, number | null, Kind][]).filter((m): m is [string, number, Kind] => m[1] != null);
  const vals = marks.map((m) => m[1]);
  const span = Math.max(...vals) - Math.min(...vals) || 1;
  const lo = Math.min(...vals) - span * 0.14;
  const hi = Math.max(...vals) + span * 0.14;
  const at = (v: number): number => Math.max(1, Math.min(99, ((v - lo) / (hi - lo)) * 100));
  return (
    <div className="pt-rail">
      <div className="pt-track">
        <i className="dn" style={{ left: 0, width: `${at(lv.bso)}%` }} />
        <i className="up" style={{ left: `${at(lv.aso)}%`, right: 0 }} />
        {marks.map(([l, v, k]) => <s key={l} className={k} style={{ left: `${at(v)}%` }} title={`${l} ${nf(v)}`} />)}
        <b style={{ left: `${at(t.ltp)}%` }} title={`Price ${nf(t.ltp)}`} />
      </div>
      <div className="pt-ends num"><span className="dn">BSO {nf(lv.bso)}</span><span className="up">ASO {nf(lv.aso)}</span></div>
    </div>
  );
}

/** Small price charts of the instruments that matter, each with its 9:15 levels. One chart per name; the big chart is on Chart View. */
export function PriceActionGrid() {
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const day = tradingDayNow();
  useOnDemand(async () => {
    try {
      const [u, scan] = await Promise.all([universe(), api<ScanState>(`/scan915?day=${day}`).catch(() => null)]);
      const out: Tile[] = [];
      for (const name of NAMES) {
        const isCmd = COMMODITY.has(name);
        const d = dayFor(name);
        let token = u.names[name];
        let lv: Lv | null = null;
        if (isCmd) {
          const c = await api<{ token: number; strikeMap: { ustrikeOne: number; ustrikeTwo: number; bstrikeOne: number; bstrikeTwo: number; vixDDUpper: number; vixDDLower: number }; open: number }>(`/commodity?name=${name}&day=${d}${asOfQuery()}`).catch(() => null);
          if (c) {
            token = c.token;
            lv = { open: c.open, aso: c.strikeMap.ustrikeOne, ast: c.strikeMap.ustrikeTwo, bso: c.strikeMap.bstrikeOne, bst: c.strikeMap.bstrikeTwo, vixu: c.strikeMap.vixDDUpper, vixl: c.strikeMap.vixDDLower };
          }
        } else {
          const it = scan?.items[name];
          if (it) {
            const tr = await api<{ trend: { vixUpper: number; vixLower: number } | null }>(`/score?name=${encodeURIComponent(name)}&day=${d}${asOfQuery()}`).catch(() => null);
            lv = { open: it.anchor, aso: it.aso, ast: it.ast, bso: it.bso, bst: it.bst, vixu: tr?.trend?.vixUpper ?? null, vixl: tr?.trend?.vixLower ?? null };
          }
        }
        if (!token) continue;
        const from = new Date(Date.parse(`${d}T00:00:00Z`) - 5 * 86400000).toISOString().slice(0, 10);
        const c = await history(token, `${from} 09:00:00`, `${d} 23:59:00`).catch(() => []);
        // with a snapshot time set, the day stops there (the candle list is a full session)
        const snap = getSnapshot();
        const bars = c.filter((k) => String(k[0]).slice(0, 10) === d && (!snap || String(k[0]).slice(11, 16) <= snap)).map((k) => ({ o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]) }));
        // the official previous close (the daily candle), as the broker uses: the last 5-minute price of that day can differ from it
        const back = new Date(Date.parse(`${d}T00:00:00Z`) - 12 * 86400000).toISOString().slice(0, 10);
        const daily = await history(token, `${back} 00:00:00`, `${d} 23:59:59`, 'day').catch(() => []);
        const before = daily.filter((k) => String(k[0]).slice(0, 10) < d);
        const prev = before.length ? Number(before[before.length - 1]![4]) : null;
        out.push({ name, token, bars, prev, ltp: bars[bars.length - 1]?.c ?? null, lv });
        setTiles([...out]);
      }
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [day]);
  const chgOf = (t: Tile): number | null => (t.ltp != null && t.prev ? ((t.ltp - t.prev) / t.prev) * 100 : null);
  // strongest and weakest are compared among the indices only
  const ranked = tiles.filter((t) => /NIFTY|SENSEX/.test(t.name) && chgOf(t) != null).sort((a, b) => chgOf(b)! - chgOf(a)!);
  const [all, setAll] = useState(() => {
    try {
      return localStorage.getItem('groot.dash.levels') === '1';
    } catch {
      return false;
    }
  });
  const showAll = (on: boolean): void => {
    setAll(on);
    try {
      localStorage.setItem('groot.dash.levels', on ? '1' : '0');
    } catch {
      /* not remembered */
    }
  };
  return (
    <section className="pa" aria-label="Price action">
      <header className="pt-head">
        <h2>Market overview</h2>
        <div className="seg" role="group" aria-label="Levels">
          <button className={!all ? 'on' : ''} onClick={() => showAll(false)}>Compact</button>
          <button className={all ? 'on' : ''} onClick={() => showAll(true)}>All levels</button>
        </div>
      </header>
      {err && <p className="banner err">{err}</p>}
      <div className="pt-groups">
      {GROUPS.map(([title, has]) => {
        const group = tiles.filter((t) => has(t.name));
        if (!group.length) return null;
        return (
      <div className={`pt-group g-${title.toLowerCase()}`} key={title}>
      <h3>{title}</h3>
      <div className="pa-grid">
        {group.map((t) => {
          const chg = chgOf(t);
          const where = standing(t.ltp, t.lv);
          const rank = ranked.length > 1 && t.name === ranked[0]!.name ? 'Strongest' : ranked.length > 1 && t.name === ranked[ranked.length - 1]!.name ? 'Weakest' : null;
          const rungs = ladder(t);
          const next = nearest(rungs, t.ltp);
          const gap = (r: Rung): string => `${r.label} ${nf(r.v)} · ${nf(Math.abs(r.v - t.ltp!))} away`;
          return (
            <article key={t.name} className="pa-tile">
              <a className="pa-main" href={`#/chart/${encodeURIComponent(t.name)}`} title={`Open ${t.name} in Chart View`}>
                <div className="pt-name">{SHORT[t.name] ?? t.name}{rank && <span className={`pa-rank ${rank === 'Strongest' ? 'up' : 'dn'}`}>{rank}</span>}</div>
                <div className="pt-price num">
                  <strong>{t.ltp != null ? nf(t.ltp) : '—'}</strong>
                  {chg != null && <em className={chg >= 0 ? 'up' : 'dn'}>{chg >= 0 ? '▲' : '▼'} {Math.abs(chg).toFixed(2)}%</em>}
                </div>
                <MiniChart t={t} />
                <div className={`pt-where ${where.t}`}>{t.lv ? where.text : 'Levels not read'}</div>
                <Rail t={t} />
                {!all && t.lv && (next.above || next.below) && (
                  <div className="pt-next num">
                    {next.above && <span>▲ {gap(next.above)}</span>}
                    {next.below && <span>▼ {gap(next.below)}</span>}
                  </div>
                )}
                {all && (
                  <ol className="pa-ladder num">
                    {rungs.map((r) => <li key={r.label} className={r.kind}><span>{r.label === 'LTP' ? 'Price' : r.label}</span><b>{nf(r.v)}</b></li>)}
                  </ol>
                )}
              </a>
              <a className="pa-kite" href={`https://kite.zerodha.com/markets/ext/chart/web/tvc/${COMMODITY.has(t.name) ? 'MCX' : 'NSE'}/${encodeURIComponent(t.name)}/${t.token}`} target="_blank" rel="noopener noreferrer" aria-label={`${t.name} on Kite`} title="Open on Kite">↗</a>
            </article>
          );
        })}
      </div>
      </div>
        );
      })}
      </div>
      {tiles.length === 0 && !err && <div className="pa-grid">{Array.from({ length: 5 }, (_, i) => <article key={i} className="pa-tile skeleton" aria-hidden="true" />)}</div>}
    </section>
  );
}
