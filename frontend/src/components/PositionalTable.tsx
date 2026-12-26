import { Fragment, useMemo, useState } from 'react';
import type { PRow } from '../pages/Positional';
import { signed, tone } from '../lib/format';
import { PosDetails, type Row as PosRow } from './PosChip';
import { TrackBell } from './TrackBell';
import { bounceRead, PositionalChecks, PositionalIdeas, telegramText } from './PositionalExtras';
import { api } from '../api';

/** The old screener's full table: verdict tabs, breadth, top picks, every column, sortable, grouped by timing. */
type Full = PRow & {
  primary: { dir?: number | null; label: string; stage?: { ok: boolean; label?: string }; mom?: { ok: boolean; score?: number } } | null;
};

const has = (s: string) => (r: PRow): boolean => r.verdict.toLowerCase().includes(s.toLowerCase());
const TABS: { group?: string; id: string; label: string; tone: string; match: (r: PRow) => boolean }[] = [
  { id: 'all', label: 'All', tone: '', match: () => true },
  { group: 'Bullish', id: 'sbuy', label: 'Strong buy', tone: 'up', match: has('STRONG BUY') },
  { id: 'buy', label: 'Buy (any)', tone: 'up', match: has('BUY') },
  { group: 'Bearish', id: 'ssell', label: 'Strong sell', tone: 'dn', match: has('STRONG SELL') },
  { id: 'sell', label: 'Sell (any)', tone: 'dn', match: has('SELL') },
  { group: 'Stage', id: 'lf', label: 'Long forming (2)', tone: 'up', match: has('LONG forming') },
  { id: 'sf', label: 'Short forming (4)', tone: 'dn', match: has('SHORT forming') },
  { id: 'basing', label: 'Basing (1)', tone: 'warn', match: has('basing') },
  { id: 'topping', label: 'Topping (3)', tone: 'warn', match: has('topping') },
  { group: ' ', id: 'watch', label: 'Watch', tone: 'warn', match: has('WATCH') },
];

const TIMING: [string, string][] = [['EARLY', 'the view is young'], ['MID', 'part of the way'], ['LATE', 'already travelled far'], ['NOT', 'price is behind where the view started'], ['NO READ', 'no directional view, or not enough history']];
const timingOf = (r: PRow): string => r.since?.label?.split(' ')[0]?.toUpperCase() ?? 'NO READ';
const groupOf = (r: PRow): string => (TIMING.some(([k]) => k === timingOf(r)) ? timingOf(r) : 'NO READ');
const toneOf = (r: PRow): string => (/caution|WATCH/i.test(r.verdict) ? 'warn' : /BUY|LONG/.test(r.verdict) ? 'up' : /SELL|SHORT/.test(r.verdict) ? 'dn' : 'flat');
const wordTone = (s: string): string => (/SHORT COVERING|LONG BUILDUP|UPTREND|BREAKOUT UP/i.test(s) ? 'up' : /UNWINDING|SHORT BUILDUP|DOWNTREND|BREAKDOWN/i.test(s) ? 'dn' : '');
const price = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 1 }));

type Val = number | string | null | undefined;
const COLS: { id: string; label: string; num?: boolean; value: (r: Full) => Val }[] = [
  { id: 'name', label: 'Symbol', value: (r) => r.name },
  { id: 'verdict', label: 'Verdict', value: (r) => r.verdict },
  { id: 'conv', label: 'Conviction %', num: true, value: (r) => r.convictionPct },
  { id: 'bounce', label: 'Next 5 days', num: true, value: (r) => r.bounce?.pct },
  { id: 'ltp', label: 'LTP', num: true, value: (r) => r.ltp },
  { id: 'stage', label: 'Trend template / stage', value: (r) => r.primary?.dir },
  { id: 'mom', label: 'Momentum', num: true, value: (r) => (r.primary?.mom?.ok ? r.primary.mom.score : null) },
  { id: 'chg', label: '20d chg %', num: true, value: (r) => r.pctChg20 },
  { id: 'trend', label: 'Trend', value: (r) => r.trendLabel },
  { id: 'brk', label: 'Breakout', value: (r) => r.breakoutLabel },
  { id: 'rs', label: 'Rel. strength', num: true, value: (r) => r.relStrength },
  { id: 'oi', label: 'Futures OI (5d)', value: (r) => r.oiLabel },
  { id: 'curve', label: 'Curve', value: (r) => r.curveLabel },
  { id: 'overlay', label: 'Overlay', num: true, value: (r) => r.overlayTotal },
  { id: 'since', label: 'View since · moved · timing', value: (r) => r.since?.days },
  { id: 'entry', label: 'Entry', num: true, value: (r) => r.entry },
  { id: 'target', label: 'Target', num: true, value: (r) => r.target },
  { id: 'stop', label: 'Stop', num: true, value: (r) => r.stop },
  { id: 'rr', label: 'R:R', num: true, value: (r) => r.riskReward },
];
const empty = (v: Val): boolean => v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v));
/** rows without a value stay at the bottom whichever way the column is sorted */
export function compareBy(value: (r: Full) => Val, dir: 1 | -1): (a: Full, b: Full) => number {
  return (a, b) => {
    const x = value(a);
    const y = value(b);
    if (empty(x) || empty(y)) return empty(x) && empty(y) ? 0 : empty(x) ? 1 : -1;
    return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)));
  };
}

const BREADTH: [number, string, string][] = [[1, 'confirmed long', 'up'], [0.5, 'forming long', 'up'], [0, 'basing', 'warn'], [-0.3, 'topping', 'warn'], [-0.5, 'forming short', 'dn'], [-1, 'confirmed short', 'dn']];

export function PositionalTable({ rows, market, day, busy, onScan, go, dayFor }: { rows: PRow[]; market: { buy: number; sell: number; watch: number; scanned: number; net?: number; label: string }; day: string; busy: boolean; onScan: (name: string) => void; go: (p: string) => void; dayFor: (n: string) => string }) {
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [minConv, setMinConv] = useState('');
  const [tradeable, setTradeable] = useState(false);
  const [grouped, setGrouped] = useState(true);
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 }>({ id: 'overlay', dir: -1 });
  const [folded, setFolded] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [ideas, setIdeas] = useState(false);
  const [sent, setSent] = useState('');

  const all = rows as Full[];
  const base = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const floor = Number(minConv) || 0;
    return all.filter((r) => (!needle || r.name.toLowerCase().includes(needle)) && (!tradeable || r.tradeable) && (floor <= 0 || (r.convictionPct ?? -1) >= floor));
  }, [all, q, minConv, tradeable]);
  const col = COLS.find((c) => c.id === sort.id) ?? COLS[0]!;
  const shown = base.filter(TABS.find((t) => t.id === tab)!.match).sort(compareBy(col.value, sort.dir));

  const read = all.filter((r) => r.primary?.dir != null);
  const net = read.length ? Math.round((read.reduce((a, r) => a + r.primary!.dir!, 0) / read.length) * 100) : 0;
  const netLabel = net >= 25 ? 'Bullish breadth' : net >= 8 ? 'Mild bullish breadth' : net <= -25 ? 'Bearish breadth' : net <= -8 ? 'Mild bearish breadth' : 'Mixed breadth';
  const count = (d: number): number => read.filter((r) => r.primary!.dir === d).length;
  const picks = (word: 'BUY' | 'SELL') => all.filter(has(word)).sort((a, b) => (word === 'BUY' ? b.overlayTotal - a.overlayTotal : a.overlayTotal - b.overlayTotal)).slice(0, 5);

  const clickSort = (id: string): void => setSort((s) => (s.id === id ? { id, dir: s.dir === 1 ? -1 : 1 } : { id, dir: COLS.find((c) => c.id === id)?.num ? -1 : 1 }));
  const line = (r: Full) => (
    <Fragment key={r.name}>
      <tr className={open === r.name ? 'open' : ''}>
        <td className="ft-name">
          <button className="chev" aria-label={`Details of ${r.name}`} aria-expanded={open === r.name} onClick={() => setOpen(open === r.name ? null : r.name)}>{open === r.name ? '⌄' : '›'}</button>
          <b>{r.name}</b>
          <span className="rowtools">
            <button className="icon-btn" title={`Scan ${r.name} again`} disabled={busy} onClick={() => onScan(r.name)}>↻</button>
            <TrackBell name={r.name} />
            <button className="icon-btn" title={`Open ${r.name} in the Chart View`} onClick={() => go(`chart/${encodeURIComponent(r.name)}/${dayFor(r.name)}`)}>▤</button>
          </span>
        </td>
        <td><span className={`vchip ${toneOf(r)}`}>{r.verdict}</span></td>
        <td className="num">{r.convictionPct == null ? '—' : `${r.convictionPct}%`}</td>
        <td title={bounceRead(r.bounce, r.primary?.stage?.ok ? (r.primary.stage as { stage?: number }).stage : undefined).tip}><span className={bounceRead(r.bounce, r.primary?.stage?.ok ? (r.primary.stage as { stage?: number }).stage : undefined).tone}>{bounceRead(r.bounce, r.primary?.stage?.ok ? (r.primary.stage as { stage?: number }).stage : undefined).main}</span><small className="muted block">{bounceRead(r.bounce, r.primary?.stage?.ok ? (r.primary.stage as { stage?: number }).stage : undefined).sub}</small></td>
        <td className="num">{price(r.ltp)}</td>
        <td className={(r.primary?.dir ?? 0) > 0 ? 'up' : 'dn'}>{r.primary?.stage?.ok ? r.primary.stage.label : (r.primary?.label ?? '—')}</td>
        <td className="num">{r.primary?.mom?.ok ? Math.round(r.primary.mom.score ?? 0) : '—'}</td>
        <td className={`num ${tone(r.pctChg20)}`}>{signed(r.pctChg20, 1)}%</td>
        <td className={wordTone(r.trendLabel)}>{r.trendLabel}</td>
        <td className={wordTone(r.breakoutLabel)}>{r.breakoutLabel}</td>
        <td className={`num ${tone(r.relStrength)}`}>{signed(r.relStrength, 1)}%</td>
        <td className={wordTone(r.oiLabel)}>{r.oiLabel}</td>
        <td>{r.curveLabel}</td>
        <td className={`num ${tone(r.overlayTotal)}`}>{r.overlayTotal.toFixed(1)}</td>
        <td>{r.since ? <>{r.since.atLeast ? '≥' : ''}{r.since.days}d{r.since.favPct != null ? <> · <span className={tone(r.since.favPct)}>{signed(r.since.favPct, 1)}%</span></> : null} · {r.since.label}</> : '—'}</td>
        <td className="num">{price(r.entry)}</td>
        <td className="num">{price(r.target)}</td>
        <td className="num">{price(r.stop)}</td>
        <td className="num">{r.riskReward == null ? '—' : r.riskReward.toFixed(1)}</td>
      </tr>
      {open === r.name && (
        <tr className="pdetail"><td colSpan={COLS.length}><div className="sw-more"><PositionalChecks r={r} market={market} /><PosDetails r={r as unknown as PosRow} day={day} /></div></td></tr>
      )}
    </Fragment>
  );

  return (
    <>
      <p className="ft-market" title="The lean from the number of buy and sell verdicts in this scan">
        <b className={market.label.includes('BULL') ? 'up' : market.label.includes('BEAR') ? 'dn' : 'warn'}>Market: {market.label.toLowerCase()}</b>
        <span className="up">{market.buy} buy</span><span className="dn">{market.sell} sell</span><span className="warn">{market.watch} watch</span><span className="muted">{market.scanned} scanned</span>
      </p>
      <div className="ft-tabs" role="tablist" aria-label="Verdict">
        {TABS.map((t) => (
          <Fragment key={t.id}>
            {t.group && <span className="ft-group">{t.group.trim()}</span>}
            <button role="tab" aria-selected={tab === t.id} className={`ft-tab ${t.tone} ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>{t.label} <small>{base.filter(t.match).length}</small></button>
          </Fragment>
        ))}
      </div>
      <div className="ft-bar">
        <span>{all.length} scanned</span>
        <button className={`chip ${tradeable ? 'on' : ''}`} onClick={() => setTradeable(!tradeable)}>Tradeable</button>
        <label><input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} /> Group by timing</label>
        <label>Min conviction % <input type="number" min={0} max={100} value={minConv} placeholder="0" onChange={(e) => setMinConv(e.target.value)} /></label>
        <button className={`chip ${ideas ? 'on' : ''}`} onClick={() => setIdeas(!ideas)}>Ideas</button>
        <button className="chip" disabled={!shown.length || sent === 'Sending…'} title="Send the names shown to your Telegram chat" onClick={() => {
          setSent('Sending…');
          api('/positional/telegram', { method: 'POST', body: { text: telegramText(shown, day) } }).then(() => setSent(`Sent ${shown.length} names`)).catch((e) => setSent(e instanceof Error ? e.message : String(e)));
        }}>Send {shown.length} to Telegram</button>
        {sent && <span className="muted" role="status">{sent}</span>}
        <input type="search" placeholder="Search results…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the results" />
      </div>
      {ideas && <PositionalIdeas rows={all} day={day} go={go} dayFor={dayFor} />}
      {read.length > 0 && (
        <section className="card ft-breadth">
          <header><b>Market breadth <small className="muted">({read.length} names in this scan)</small></b><span className={`vchip ${net >= 8 ? 'up' : net <= -8 ? 'dn' : 'warn'}`}>{netLabel} ({signed(net, 0)})</span></header>
          <div className="ft-meter">{BREADTH.map(([d, label, t]) => <i key={d} className={`${t} ${Math.abs(d) < 1 ? 'soft' : ''}`} style={{ flex: count(d) }} title={`${count(d)} ${label}`} />)}</div>
          <p>{BREADTH.map(([d, label, t]) => <span key={d} className={t}>{count(d)} {label}</span>)}</p>
          <small className="muted">A slow, multi-week read from the 150 to 200 day averages, not a same-day signal. Not back-tested against index returns.</small>
        </section>
      )}
      {(['BUY', 'SELL'] as const).map((w) => {
        const list = picks(w);
        return list.length ? (
          <div className="ft-picks" key={w}>
            <span className={w === 'BUY' ? 'up' : 'dn'}>Top {w.toLowerCase()}</span>
            {list.map((r) => <button key={r.name} className={`chip ${w === 'BUY' ? 'up' : 'dn'}`} title={r.verdict} onClick={() => go(`chart/${encodeURIComponent(r.name)}/${dayFor(r.name)}`)}>{r.name} <small>{signed(r.overlayTotal, 1)}</small></button>)}
          </div>
        ) : null;
      })}
      <div className="tablewrap ft-wrap">
        <table className="tbl ft-tbl">
          <thead>
            <tr>
              {COLS.map((c) => (
                <th key={c.id} className={c.num ? 'num' : ''} aria-sort={sort.id === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button onClick={() => clickSort(c.id)}>{c.label}<i>{sort.id === c.id ? (sort.dir === 1 ? '▲' : '▼') : '↕'}</i></button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!grouped && shown.map(line)}
            {grouped && TIMING.map(([k, say]) => {
              const list = shown.filter((r) => groupOf(r) === k);
              if (!list.length) return null;
              const closed = folded.includes(k);
              return (
                <Fragment key={k}>
                  <tr className="ft-head"><td colSpan={COLS.length}>
                    <button aria-expanded={!closed} onClick={() => setFolded(closed ? folded.filter((x) => x !== k) : [...folded, k])}>{closed ? '›' : '⌄'} <b>{k === 'NOT' ? 'NOT WORKING' : k}</b> {list.length} of {shown.length} — {say}</button>
                  </td></tr>
                  {!closed && list.map(line)}
                </Fragment>
              );
            })}
            {!shown.length && <tr><td colSpan={COLS.length} className="muted">No name matches these filters.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
