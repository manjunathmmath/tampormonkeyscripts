import { FutRead } from './FutFlow';
import type { ReactNode } from 'react';
import type { OiAnalysis } from '../api';
import { dayFor, asOfQuery, isMcxName, nf, nfi, signed } from '../lib/format';
import { useAnswer } from '../lib/entryStore';
import { useBoards } from '../pages/BoardCards';
import { q, useLive, type Outlook } from '../pages/DashboardPanels';
import { change, label, useLines } from '../pages/NowBoard';
import type { FutData } from './FutBar';
import { OiObvBars } from './OiObvBars';
import { TodaySummary } from './TodaySummary';

const tn = (n: number): string => (n > 0 ? 'up' : n < 0 ? 'dn' : 'flat');
const callTn = (c: string): string => (/LONG|BUY/.test(c) ? 'up' : /SHORT|SELL/.test(c) ? 'dn' : 'flat');
const IDX = ['NIFTY 50', 'NIFTY BANK', 'SENSEX'];

interface Gates { v: { call: string; conf: string | null; headline: string; tone: string }; rows: { key: string; title: string; tone: string; line: string }[] }
interface Cons { outcome: string; net: number; agree: number; voting: number; families: { name: string; dir: number }[] }
interface Lx { status: string; reason?: string; live: number; agree: number; against: number; checks: { key: string; label: string; state?: string; text: string }[] }
interface Sg { strategy: string | null; agreement: { agree: number; total: number; pct: number; label: string } | null; timing: { pct: number; label: string; checks: { label: string; s: number; why: string }[] } | null }
interface Fv { call: string; headline: string; action: string; conf: string | null; warn: string[] }
interface Pos { rows?: { name: string; verdict: string; convictionPct: number | null; entry: number | null; stop: number | null; target: number | null; since: { label: string; days: number } | null; primary: { label: string } | null }[]; day?: string }
interface Sqz { signal: { active: boolean; type: string; probability: number; nearExpiry: boolean; daysToExpiry: number | null }; watch: { willBe: string; streak: number } | null }
interface Crv { state?: string; annualizedPct?: number; lean?: string; unavailable?: string; diffPct?: number }
interface Ofl { imb?: number; buy?: number; sell?: number; label?: string; unavailable?: string }
interface Cv { label: string; lines: { ok: boolean | null; text: string }[]; trade: { dir: string; entry: number; stop: string; target: string } | null }
interface Cg { unavailable?: string; signal?: string; fairValue?: number; gap?: number | null; wti?: { cur: number; prev: number } | null; usdInr?: number | null }

const Blk = ({ title, children }: { title: string; children: ReactNode }) => <section className="rd-b"><h5>{title}</h5>{children}</section>;
const Row = ({ k, v, t, title }: { k: ReactNode; v: ReactNode; t?: string; title?: string }) => <div className="rd-r" title={title}><span className="rd-k">{k}</span><span className={`rd-v num ${t ?? ''}`}>{v}</span></div>;
const Dot = ({ t }: { t: string }) => <i className={`rd-dot ${t}`} aria-hidden="true" />;
const Chip = ({ ok, children, title }: { ok: boolean | null; children: ReactNode; title?: string }) => <span title={title} className={`rd-chip ${ok === true ? 'up' : ok === false ? 'dn' : 'flat'}`}>{ok === true ? '✓' : ok === false ? '✗' : '–'} {children}</span>;

/** true while this name's market is open and the screen shows today (not a replay or a snapshot time): the parts that follow the ticks reload every 30 s */
function marketLive(name: string, mcx: boolean): boolean {
  if (asOfQuery()) return false;
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  if (dayFor(name) !== ist.toISOString().slice(0, 10)) return false;
  const wd = ist.getUTCDay();
  if (wd === 0 || wd === 6) return false;
  const m = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return m >= 9 * 60 + 15 && m <= (mcx ? 23 * 60 + 55 : 15 * 60 + 30);
}

/**
 * Everything about one chart's name, gathered once (hooks), then drawn as blocks (one chart) or as a column of the comparison table (several).
 */
function useReadout(name: string) {
  const idx = IDX.includes(name);
  const mcx = isMcxName(name);
  const live = marketLive(name, mcx);
  const lines = useLines([name]);
  const { data: o } = useLive<Outlook>(`/outlook?${q(name)}`, live ? 30000 : 60000, live);
  const gatesL = useLive<Gates>(`/focus?${q(name)}`, live ? 30000 : 60000, live);
  const gates = gatesL.data;
  const cons = useLive<Cons>(`/consensus?${q(name)}`, 300000).data;
  const lx = useLive<Lx>(`/livecontext?${q(name)}`, 120000).data;
  const sr = useLive<{ spot: number | null; zones: { price: number; dist: number; strength: number; items: { src: string }[] }[] }>(`/levels?${q(name)}`, live ? 30000 : 60000, live).data;
  const sg = useLive<Sg>(`/signals?${q(name)}`).data;
  const fut = useLive<FutData>(`/futures?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 120000).data;
  const pos = useLive<Pos>('/positional', 120000).data;
  const sqz = useLive<Sqz>(`/squeeze?${q(name)}`, 120000).data;
  const crv = useLive<Crv>(`/curve?${q(name)}`, 300000).data;
  const ofl = useLive<Ofl>(`/orderflow?${q(name)}`, 15000).data;
  const oiL = useLive<OiAnalysis>(`/oi?${q(name)}&strikes=8`, live ? 30000 : 120000, live);
  const oi = oiL.data;
  const stamps = [gatesL.at, oiL.at].filter((x): x is number => !!x);
  const updated = stamps.length ? Math.min(...stamps) : null;
  const fv = useLive<Fv>(`/finalverdict?${q(name)}`).data;
  const cv = useLive<Cv>(`/verdict?${q(name)}`).data;
  const cg = useLive<Cg>(`/commodity/global?${q(name)}`).data;
  const boards = useBoards().data;
  const ans = useAnswer(name);

  const plan = o?.ok ? o.plan : null;
  const spot = sr?.spot ?? (o?.ok ? o.spot : null) ?? null;
  const chg = change(lines[name]);
  const trend = boards?.trend.find((x) => x.name === name);
  const posRow = pos?.rows?.find((r) => r.name === name);
  const up = (sr?.zones ?? []).filter((z) => z.price > (spot ?? 0)).sort((a, b) => a.price - b.price).slice(0, 4).reverse();
  const dn = (sr?.zones ?? []).filter((z) => z.price <= (spot ?? 0)).sort((a, b) => b.price - a.price).slice(0, 4);
  const lvl = (z: (typeof up)[number], t: string) => (
    <div key={`${t}${z.price}`} className="rd-r" title={z.items.map((i) => i.src).join(', ')}>
      <b className={`num ${t}`}>{nfi(z.price)}{z.strength >= 3 ? ' ★' : ''}</b><span className="rd-k"><span className="num">{signed(z.dist, 0)}</span> {[...new Set(z.items.map((i) => i.src))].slice(0, 2).join(', ')}</span>
    </div>
  );
  const atm = oi ? oi.rows.findIndex((r) => r.atm) : -1;
  const chain = oi && atm >= 0 ? oi.rows.slice(Math.max(0, atm - 3), atm + 4) : oi ? oi.rows.slice(0, 7) : [];
  const fq = fut?.quote;
  const fchg = fq && fut?.prev.close ? ((fq.close - fut.prev.close) / fut.prev.close) * 100 : null;
  const oiChg = fq?.oi != null && fut?.prev.oi ? ((fq.oi - fut.prev.oi) / fut.prev.oi) * 100 : null;
  return { name, idx, mcx, o, gates, cons, lx, sg, fut, pos, sqz, crv, ofl, oi, fv, cv, cg, trend, posRow, ans, plan, spot, chg, up, dn, lvl, chain, fq, fchg, oiChg, sr, updated };
}
type RD = ReturnType<typeof useReadout>;

const ORDER = [14, 13, 4, 0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 15];
const TITLES = ['The call', 'Trade plan', 'Entry now', 'The five gates', 'Verdict', 'Direction', 'Trend probability', 'Levels', 'Signal agreement and timing', 'Futures', 'Positional (swing)', 'Live context checks', 'Curve', 'Option chain', 'OI change and OBV by strike', 'How to read the plan lines'];
const nv = (v: string | number | null | undefined): number => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

/** one sentence on what the option chain says: where calls cap the price, where puts hold it, what was added today, and which way the put-call ratio leans */
function chainReading(oi: OiAnalysis): { text: string; rowCE: string | null; rowPE: string | null } {
  const rows = oi.rows;
  const atm = rows.findIndex((r) => r.atm);
  const top = (f: (r: (typeof rows)[number]) => number, from: number, to: number): (typeof rows)[number] | null => rows.slice(from, to).reduce<(typeof rows)[number] | null>((m, r) => (f(r) > (m ? f(m) : 0) ? r : m), null);
  const resW = oi.walls?.resistance.find((w) => w.tier === 'primary') ?? oi.walls?.resistance[0];
  const supW = oi.walls?.support.find((w) => w.tier === 'primary') ?? oi.walls?.support[0];
  const rCE = top((r) => nv(r.oiCE), Math.max(0, atm), rows.length);
  const rPE = top((r) => nv(r.oiPE), 0, atm >= 0 ? atm + 1 : rows.length);
  const res = resW?.strike ?? (rCE ? nv(rCE.strike) : null);
  const sup = supW?.strike ?? (rPE ? nv(rPE.strike) : null);
  const addCE = top((r) => nv(r.chgCE), 0, rows.length);
  const addPE = top((r) => nv(r.chgPE), 0, rows.length);
  // the lean comes from what was ADDED today, not from the standing put/call ratio: that sits above 1 on most days, so on its own it always reads bullish
  const addC = rows.reduce((t, r) => t + Math.max(0, nv(r.chgCE)), 0);
  const addP = rows.reduce((t, r) => t + Math.max(0, nv(r.chgPE)), 0);
  const lean = addC + addP <= 0 ? '' : addC > addP * 1.25 ? 'more calls than puts added today: resistance building, leaning bearish' : addP > addC * 1.25 ? 'more puts than calls added today: support building, leaning bullish' : 'calls and puts added about evenly';
  const pcrNote = Number.isFinite(parseFloat(oi.pcr)) ? `PCR ${oi.pcr} (the standing ratio, usually above 1, so it says little on its own).` : '';
  const sg = (v: string): string => (/^[-−+]/.test(v.trim()) ? v : `+${v}`);
  const parts = [
    res != null && sup != null ? `Resistance ${nfi(res)}, support ${nfi(sup)}.` : res != null ? `Resistance ${nfi(res)}.` : sup != null ? `Support ${nfi(sup)}.` : '',
    addCE || addPE ? `Biggest new positions today: ${addCE ? `calls at ${nfi(nv(addCE.strike))} (${sg(addCE.chgCE)})` : ''}${addCE && addPE ? ', ' : ''}${addPE ? `puts at ${nfi(nv(addPE.strike))} (${sg(addPE.chgPE)})` : ''}.` : '',
    lean ? `${lean[0]!.toUpperCase()}${lean.slice(1)}.` : '',
    pcrNote,
  ].filter(Boolean);
  return { text: parts.join(' '), rowCE: rCE?.strike ?? null, rowPE: rPE?.strike ?? null };
}

export const READOUT_TITLES = ORDER.map((i) => TITLES[i]!);

/** the fourteen sections of one name's readout, in order; null when a section does not apply to that name */
function sections(d: RD, rules: ReactNode): ReactNode[] {
  const { name, idx, mcx, o, gates, cons, lx, sg, fut, pos, crv, oi, fv, cv, cg, trend, posRow, ans, plan, spot, chg, up, dn, lvl, chain, fq, fchg, oiChg, sr } = d;
  const all: ReactNode[] = [
    <>
      <div className="rd-call"><b className={`rd-big ${callTn(gates?.v.call ?? '')}`}>{gates?.v.call ?? '…'}</b>{gates?.v.conf && <small className="muted">{gates.v.conf.toLowerCase()} confidence</small>}
        <span className="rd-px num">{label(name)} {spot != null ? nf(spot) : '—'}{chg != null && <i className={chg >= 0 ? 'up' : 'dn'}> {signed(chg)}%</i>}</span></div>
      <p className="rd-t">{gates?.v.headline ?? 'Reading the gates…'}</p>
      <div className="rd-rules">{rules}</div>
    </>,
    <>
      {plan && o?.ok ? (
        <>
          <div className="rd-r"><b className={plan.long ? 'up' : 'dn'}>{o.forced ? 'LEAN' : 'PLAN'} {plan.long ? 'LONG' : 'SHORT'}</b><span className="rd-k">{['', 'low', 'medium', 'high'][o.rank]} confidence{cons ? ` · net ${signed(cons.net, 2)} · ${cons.agree} of ${cons.voting} groups` : ''}</span></div>
          <Row k="Entry" v={<>{nfi(plan.entryPx)}{plan.atLevel ? ' · at the zone' : ''}</>} />
          <Row k="Stop" v={nfi(plan.stop)} t="dn" />
          <Row k="Target 1 · 2" v={`${plan.t1 ? nfi(plan.t1.price) : '—'} · ${plan.t2 ? nfi(plan.t2.price) : '—'}`} t="up" />
          <Row k="Reward : risk" v={plan.rr != null ? `${plan.rr.toFixed(1)} : 1` : '—'} />
          {o.rankNote && <p className="rd-w">{o.rankNote}</p>}
          {plan.heldNote && <p className="rd-n">{plan.heldNote}</p>}
        </>
      ) : <p className="rd-n">{!o ? 'Loading the plan…' : o.why || 'No clear direction, so no plan.'}</p>}
    </>,
    ans ? (
      <>
        <div className="rd-r"><b className={ans.tone}>{ans.title}</b></div>
        <p className="rd-n">{ans.text}</p>
        <div className="rd-chips">{ans.checks.map((c) => <Chip key={c.label} ok={c.ok} title={c.text}>{c.label}</Chip>)}</div>
      </>
    ) : null,
    gates ? <>{gates.rows.map((r) => <div key={r.key} className="rd-g" title={r.line}><Dot t={r.tone} /><b>{r.title}</b><span>{r.line}</span></div>)}</> : <p className="rd-n">Reading the gates…</p>,
    idx && fv ? (
      <>
        <div className="rd-r"><b className={callTn(fv.call)}>{fv.call}</b><span className="rd-k">{fv.conf ? `${fv.conf.toLowerCase()} confidence` : ''} · 9:15 plan</span></div>
        <p className="rd-t">{fv.headline}</p>
        <p className="rd-n">{fv.action}</p>
        {fv.warn.map((w, i) => <p key={i} className="rd-w">{w}</p>)}
      </>
    ) : mcx && cv ? (
      <>
        <div className="rd-r"><b className={callTn(cv.label)}>{cv.label}</b></div>
        {cv.lines.map((l, i) => <div key={i} className={`rd-g ${l.ok === true ? 'up' : l.ok === false ? 'dn' : 'flat'}`}><span>{l.ok === true ? '✓' : l.ok === false ? '✗' : '•'} {l.text}</span></div>)}
        {cv.trade && <Row k="Trade" v={`${cv.trade.dir} ${nf(cv.trade.entry)} · stop ${cv.trade.stop} · target ${cv.trade.target}`} />}
      </>
    ) : null,
    <>
      <TodaySummary key={name} name={name} withAnswer={false} />
      {lx && !lx.reason && <Row k="Morning view" v={lx.status} t={/STALE/.test(lx.status) ? 'dn' : /WEAK/.test(lx.status) ? 'flat' : 'up'} title={`${lx.agree} checks agree, ${lx.against} against`} />}
      {lx && !lx.reason && <Row k="Live view" v={`${signed(lx.live, 0)} of 10`} t={tn(lx.live)} title={`${lx.agree} agree · ${lx.against} against`} />}
      {cons && <div className="rd-chips">{cons.families.map((f) => <span key={f.name} className={`rd-chip ${tn(f.dir)}`}>{f.dir > 0 ? '▲' : f.dir < 0 ? '▼' : '–'} {({ zone: '9:15', trend: 'levels', futures: 'futures', options: 'OI/OBV', orderflow: 'orders', curve: 'curve' } as Record<string, string>)[f.name] ?? f.name}</span>)}</div>}
    </>,
    trend ? (
      <>
        <div className="rd-r"><b className={trend.bullPct >= 52 ? 'up' : trend.bullPct <= 48 ? 'dn' : 'flat'}>{trend.verdict}</b><span className="rd-k num">{trend.bullPct}% bull · {trend.bearPct}% bear</span></div>
        <div className="rd-bar" aria-hidden="true"><i className="up" style={{ width: `${trend.bullPct}%` }} /><i className="dn" style={{ width: `${trend.bearPct}%` }} /></div>
        <Row k="Confidence" v={`${trend.confidence} / 100`} />
        <Row k={trend.vix.label} v={`${trend.vix.value ? trend.vix.value.toFixed(1) : '—'} ×${trend.vix.modifier.toFixed(2)}`} />
        <div className="rd-chips">{trend.signals.map((s) => <span key={s.key} className={`rd-chip ${s.dir === 'bull' ? 'up' : s.dir === 'bear' ? 'dn' : 'flat'}`} title={String(s.value)}>{s.dir === 'bull' ? '▲' : s.dir === 'bear' ? '▼' : '●'} {s.label}</span>)}</div>
      </>
    ) : null,
    sr ? (
      <>
        {up.map((z) => lvl(z, 'dn'))}
        <div className="rd-r rd-now"><b className="num">{spot != null ? nfi(spot) : '—'}</b><span className="rd-k">price now</span></div>
        {dn.map((z) => lvl(z, 'up'))}
      </>
    ) : <p className="rd-n">Loading the levels…</p>,
    sg ? (
      <>
        {sg.strategy && <p className="rd-n">{sg.strategy}</p>}
        {sg.agreement && <Row k="Agreement" v={`${sg.agreement.pct}% · ${sg.agreement.agree} of ${sg.agreement.total} · ${sg.agreement.label.toLowerCase()}`} t={sg.agreement.pct >= 65 ? 'up' : sg.agreement.pct >= 45 ? 'flat' : 'dn'} />}
        {sg.timing && <Row k="Entry timing" v={`${sg.timing.pct}% · ${sg.timing.label.toLowerCase()}`} t={sg.timing.pct >= 70 ? 'up' : sg.timing.pct >= 50 ? 'flat' : 'dn'} />}
        {sg.timing && <div className="rd-chips">{sg.timing.checks.map((c) => <Chip key={c.label} ok={c.s > 0 ? true : c.s < 0 ? false : null} title={c.why}>{c.label}</Chip>)}</div>}
        {!sg.agreement && !sg.timing && <p className="rd-n">Not enough signals loaded yet.</p>}
      </>
    ) : <p className="rd-n">Loading…</p>,
    <>
      <FutRead name={name} />
      {fut && fq ? (
        <>
          <div className="rd-r"><b className={/LONG|SHOT|BULLS|DEFENCE_BUY/.test(fut.remark) ? 'up' : /SHORT|BEARS|DEFENCE_SELL|UNWIND/.test(fut.remark) ? 'dn' : 'flat'}>{fut.remark.replace('SHOT_', 'SHORT_').replace(/_/g, ' ').toLowerCase()}</b></div>
          <Row k={`Future ${new Date(`${fut.expiry}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' })}`} title={`${fut.symbol}, lot ${fut.lotSize}`} v={<>{nf(fq.close)}{fchg != null && <i className={tn(fchg)}> {signed(fchg)}%</i>}</>} />
          <Row k="Open interest" v={fq.oi != null ? <>{nfi(fut.lotSize > 1 ? fq.oi / fut.lotSize : fq.oi)}{oiChg != null && <i className={tn(oiChg)}> {signed(oiChg)}%</i>}</> : '—'} />
          <Row k="High · low" v={`${nf(fq.high)} · ${nf(fq.low)}`} />
          <Row k="Volume" v={`${nfi(fq.volume)} lots`} />
        </>
      ) : <p className="rd-n">No futures reading.</p>}
      {mcx && cg && !cg.unavailable && (
        <>
          <Row k="Global signal" v={cg.signal ?? '—'} />
          <Row k="WTI now · prev" v={cg.wti ? `${cg.wti.cur.toFixed(2)} · ${cg.wti.prev.toFixed(2)}` : '—'} />
          <Row k="USD/INR" v={cg.usdInr?.toFixed(2) ?? '—'} />
          <Row k="Fair value" v={cg.fairValue ? `${nf(cg.fairValue)}${cg.gap != null ? ` (${signed(cg.gap, 1)}%)` : ''}` : '—'} />
        </>
      )}
    </>,
    !pos ? <p className="rd-n">Loading…</p> : !posRow ? <p className="rd-n">Not in the last scan{pos.day ? ` (${pos.day})` : ''}.</p> : (
      <>
        <Row k="Verdict" v={`${posRow.verdict}${posRow.convictionPct != null ? ` · ${posRow.convictionPct}%` : ''}`} />
        {posRow.primary && <Row k="View" v={posRow.primary.label} />}
        {posRow.since && <Row k="Since" v={`${posRow.since.label} · ${posRow.since.days} d`} />}
        {posRow.entry != null && <Row k="Entry · stop · target" v={`${nf(posRow.entry)} · ${posRow.stop != null ? nf(posRow.stop) : '—'} · ${posRow.target != null ? nf(posRow.target) : '—'}`} />}
      </>
    ),
    lx && !lx.reason ? <div className="rd-chips">{lx.checks.map((c) => <Chip key={c.key} ok={c.state === 'agree' ? true : c.state === 'against' ? false : null} title={c.text}>{c.label}</Chip>)}</div> : null,
    <>
      {crv && (crv.unavailable || !crv.state ? <Row k="Shape" v="—" /> : <Row k="Shape" v={`${crv.state}${crv.annualizedPct != null ? ` · ${signed(crv.annualizedPct, 1)}% a year` : ''}`} title={crv.lean} />)}
    </>,
    chain.length > 0 && oi ? (
      <>
        <p className="rd-t">{chainReading(oi).text}</p>
        <p className="rd-n">Expiry {oi.expiry}{oi.expiry === oi.day ? ' (today)' : ''}</p>
        <div className="oc" role="table" aria-label="Option chain around the money">
          <div className="oc-h" role="row"><span title="New call positions added since the open (minus = closed)">Added</span><b className="dn">Calls · resistance</b><span>Strike</span><b className="up">Puts · support</b><span title="New put positions added since the open (minus = closed)">Added</span></div>
          {(() => {
            const m = Math.max(...chain.flatMap((r) => [nv(r.oiCE), nv(r.oiPE)]), 1e-9);
            const sgn = (v: string): string => (/^[-−+]/.test(v.trim()) ? v : `+${v}`);
            const tag = (strike: string, arr: { strike: number }[] | undefined, p: string): string => { const i = (arr ?? []).findIndex((w) => w.strike === nv(strike)); return i >= 0 ? `${p}${i + 1}` : ''; };
            return chain.map((r) => {
              const rt = tag(r.strike, oi.walls?.resistance, 'R');
              const st = tag(r.strike, oi.walls?.support, 'S');
              return (
                <div key={r.strike} className={`oc-r${r.atm ? ' atm' : ''}`} role="row">
                  <span className={`oc-a num ${nv(r.chgCE) >= 0 ? '' : 'cut'}`}>{sgn(r.chgCE)}</span>
                  <span className="oc-bar ce"><i style={{ width: `${(nv(r.oiCE) / m) * 100}%` }} /><b className="num">{r.oiCE}</b></span>
                  <span className="oc-k num">{r.strike}{r.atm && <em className="oc-tag atm">price</em>}{rt && <em className="oc-tag r">{rt}</em>}{st && <em className="oc-tag s">{st}</em>}</span>
                  <span className="oc-bar pe"><i style={{ width: `${(nv(r.oiPE) / m) * 100}%` }} /><b className="num">{r.oiPE}</b></span>
                  <span className={`oc-a num ${nv(r.chgPE) >= 0 ? '' : 'cut'}`}>{sgn(r.chgPE)}</span>
                </div>
              );
            });
          })()}
        </div>
        <p className="rd-n oc-how">Bars = open interest now (lakh) · Added = new positions since the open, minus = closed · R resistance, S support</p>
      </>
    ) : null,
    oi && oi.rows.length > 0 ? <OiObvBars rows={oi.rows} walls={oi.walls} half={138} name={name} spot={oi.ltp} /> : null,
    true ? (
      <p className="rd-n"><b>Entry rating</b> (on the chart's ENTRY line): from past days with the same stop and target distances. <b>GOOD</b> made money on average and hit the target in 3+ of 10. <b>EVEN</b> about break-even. <b>WEAK</b> lost on average. <b>LONG SHOT</b> made money on average but hit the target in under 3 of 10, so most tries lose. EXIT / TARGET % = how often price reached that distance first. Past distances only, not today's chance.</p>
    ) : null,
  ];
  const first = all[ORDER[0]!];
  const line = d.updated ? <p className="rd-n rd-upd" title="When the oldest part of this readout was last fetched. Each part reloads on its own timer (15 s to 5 min) while Auto is on, or when you press Refresh.">Updated {new Date(d.updated).toLocaleTimeString('en-GB')}</p> : null;
  return ORDER.map((i, k) => (k === 0 && first ? <>{first}{line}</> : all[i]));
}

/** One chart's readout as blocks that flow into columns (used when a single chart is shown). */
export function Readout({ name, rules }: { name: string; rules: ReactNode }) {
  const d = useReadout(name);
  return (
    <div className="rd" aria-label={`Details of ${name}`}>
      {sections(d, rules).map((n, i) => (n ? <Blk key={i} title={READOUT_TITLES[i]!}>{n}</Blk> : null))}
    </div>
  );
}

/** One chart's column of the comparison table: every section is a cell on the row shared with the other charts. */
export function CompareCol({ name, rules, first = true }: { name: string; rules: ReactNode; first?: boolean }) {
  const d = useReadout(name);
  return (
    <div className="cmp-col" aria-label={`Details of ${name}`}>
      <div className="cmp-name">
        <b>{label(name)}</b>
        {d.gates?.v.call && <span className={`cmp-call ${d.gates.v.call === 'LONG' ? 'up' : d.gates.v.call === 'SHORT' ? 'dn' : 'flat'}`}>{d.gates.v.call}</span>}
        <span className="num cmp-px">{d.spot != null ? nf(d.spot) : '—'}{d.chg != null && <i className={d.chg >= 0 ? 'up' : 'dn'}> {signed(d.chg)}%</i>}</span>
      </div>
      {sections(d, rules).map((n, i) => {
        // the legend explains the plan lines of every column, so it is written once, in the first
        const legend = READOUT_TITLES[i] === 'How to read the plan lines';
        return <div key={i} className="cmp-c"><h5>{legend && !first ? '' : READOUT_TITLES[i]}</h5>{legend && !first ? null : n ?? <span className="rd-n">—</span>}</div>;
      })}
    </div>
  );
}

/** The comparison table: a label column and one column per chart, rows lined up so the charts read across. */
export function CompareTable({ names, rules }: { names: string[]; rules: (name: string) => ReactNode }) {
  return (
    <div className={`rd cmp${names.length === 1 ? ' one' : ''}`} style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}>
      {names.map((n, i) => <CompareCol key={`${i}-${n}`} name={n} rules={rules(n)} first={i === 0} />)}
    </div>
  );
}
