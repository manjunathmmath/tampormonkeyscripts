import { useEffect, useState } from 'react';
import { api } from '../api';
import { nf, nfi, signed, tone } from '../lib/format';
import { usePoll } from '../lib/hooks';
import { InsightModal } from '../components/Insights';
import { Card } from './DashboardPanels';

interface Trend { verdict: string; dir: number; conviction: number | null; timing: string | null }
interface Row { trend?: Trend; name: string; ltp: number; zone: string | null; changePct: number; relPct: number; turnover: number; points: number; dir: number; why: string }
interface Detail {
  name: string; dir: number; call: 'TRADE' | 'WAIT' | 'AVOID'; headline: string; price: number | null; changePct: number | null; screen: string | null;
  consensus: { outcome: string; agree: number; voting: number } | null;
  plan: { long: boolean; entry: number; stop: number; t1: number | null; t2: number | null; rr: number | null } | null;
  walls: { resistance: number[]; support: number[]; maxPain: number | null; pcr: string } | null;
  size: { options: { label: string; lots: number; worst: number; legs: string }[]; futures: number | null; shares: number | null } | null;
  checks: { key: string; label: string; ok: boolean; text: string }[];
  follow?: { outcome: string; text: string; at: string };
  trend?: Trend | null; agree?: 'WITH' | 'NONE' | 'AGAINST';
}
interface ReportData {
  day: string; trendDay?: string; stages: { first?: string; shortlist?: string; trade?: string }; followedAt: string | null; picks: string[]; errors: string[]; rows: Row[]; indices: Detail[]; names: Detail[];
  market: {
    indices: { name: string; price: number; changePct: number; zone: string | null }[]; vix: { value: number; changePct: number } | null; gift: { changePct: number } | null;
    advances: number; declines: number; zones: Record<string, number>; events: { time: string; title: string }[]; headlines: string[]; expiry: string[];
  } | null;
}
interface State { running: string | null; progress: string; report: ReportData | null }

const RUN = [['first', 'First look'], ['shortlist', 'Screen stocks'], ['trade', 'Full report'], ['follow', 'Follow up']] as const;

const AGREE = { WITH: 'With daily trend', NONE: 'No clear daily trend', AGAINST: 'Against daily trend' } as const;
const trendText = (t: Trend | null | undefined): string => (t ? [t.verdict, t.conviction != null ? `${t.conviction}%` : '', t.timing ?? ''].filter(Boolean).join(' · ') : '');

/** how the plans did, split by agreement with the daily trend (names with a follow-up only) */
export function followSplit(items: Detail[]): { label: string; total: number; target: number; stopped: number; open: number; none: number }[] {
  return (['WITH', 'NONE', 'AGAINST'] as const).map((a) => {
    const f = items.filter((d) => d.follow && (d.agree ?? 'NONE') === a).map((d) => d.follow!.outcome);
    const n = (o: string): number => f.filter((x) => x === o).length;
    return { label: AGREE[a], total: f.length, target: n('TARGET'), stopped: n('STOPPED'), open: n('OPEN'), none: n('NOT ENTERED') };
  });
}

const csvCell = (v: unknown): string => {
  const s = v == null ? '' : String(v);
  // a leading = + - @ would be read as a formula by a spreadsheet
  const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function reportCsv(r: ReportData): string {
  const head = ['Name', 'Call', 'Direction', 'Price', 'Change %', 'vs NIFTY %', '9:15 zone', 'Entry', 'Stop', 'Target 1', 'Target 2', 'Reason', 'Follow-up', 'Daily trend', 'Agreement'];
  const full = new Map([...r.indices, ...r.names].map((d) => [d.name, d]));
  const all = [...r.indices.map((d) => d.name), ...r.rows.map((x) => x.name)];
  const lines = all.map((name) => {
    const d = full.get(name);
    const x = r.rows.find((y) => y.name === name);
    const dir = d?.dir ?? x?.dir ?? 0;
    return [name, d?.call ?? 'NOT SHORTLISTED', dir > 0 ? 'LONG' : dir < 0 ? 'SHORT' : '', d?.price ?? x?.ltp, d?.changePct ?? x?.changePct, x?.relPct, x?.zone, d?.plan?.entry, d?.plan?.stop, d?.plan?.t1, d?.plan?.t2, d?.headline ?? x?.why, d?.follow?.text, trendText(d?.trend ?? x?.trend), d?.agree ? AGREE[d.agree] : ''].map(csvCell).join(',');
  });
  return [head.join(','), ...lines].join('\n');
}

function Item({ d, open, onToggle, onDetails, go }: { d: Detail; open: boolean; onToggle: () => void; onDetails: () => void; go: (p: string) => void }) {
  const p = d.plan;
  return (
    <li className={`rp c-${d.call}`}>
      <button type="button" onClick={onToggle} aria-expanded={open}>
        <b>{d.name}</b>
        <span className="rp-call">{d.call}</span>
        {d.dir !== 0 && <span className={`call ${d.dir > 0 ? 'up' : 'dn'}`}>{d.dir > 0 ? 'LONG' : 'SHORT'}</span>}
        {d.changePct != null && <span className={`num ${tone(d.changePct)}`}>{signed(d.changePct)}%</span>}
        {d.agree && d.dir !== 0 && <em className={`rp-agree a-${d.agree}`}>{AGREE[d.agree]}</em>}
        <span>{d.follow ? d.follow.text : d.headline}</span>
      </button>
      {open && (
        <div className="rp-body">
          {d.follow && <p><b>Since the report ({d.follow.at}):</b> {d.follow.text}</p>}
          {d.screen && <p className="muted">{d.screen}</p>}
          <p>Daily chart (previous close): <b>{trendText(d.trend) || 'not read'}</b></p>
          {d.consensus && <p>Signals: <b>{d.consensus.outcome}</b>, {d.consensus.agree} of {d.consensus.voting} groups agree.</p>}
          {p && d.dir !== 0 && p.long === d.dir > 0 && (
            <p className="num">Plan at the report time: entry <b>{nf(p.entry)}</b> · stop <b>{nf(p.stop)}</b>{p.t1 != null && <> · target <b>{nf(p.t1)}</b></>}{p.t2 != null && <> · next <b>{nf(p.t2)}</b></>}{p.rr != null && <> · R:R {p.rr.toFixed(1)}</>}. Cancel the idea if price goes beyond the stop.</p>
          )}
          {d.walls && <p className="num">Resistance (call walls) {d.walls.resistance.map((x) => nfi(x)).join(', ') || '—'} · support (put walls) {d.walls.support.map((x) => nfi(x)).join(', ') || '—'} · max pain {d.walls.maxPain != null ? nfi(d.walls.maxPain) : '—'} · PCR {d.walls.pcr}</p>}
          {d.size && (
            <ul className="num">
              {d.size.options.map((o) => <li key={o.label}><b>{o.label}: {o.lots} lot{o.lots > 1 ? 's' : ''}</b> ({o.legs}), worst loss ₹{nfi(o.worst)}</li>)}
              {d.size.futures != null && <li>Futures: {d.size.futures} lot(s), only if the stop holds</li>}
              {d.size.shares != null && <li>Shares: {nfi(d.size.shares)} (capped at 5 × capital), only if the stop holds</li>}
            </ul>
          )}
          {d.checks.length > 0 && (
            <ul className="rp-checks">{d.checks.map((c) => <li key={c.key}><b className={c.ok ? 'up' : 'dn'}>{c.ok ? '✓' : '✗'}</b><b>{c.label}</b><span>{c.text}</span></li>)}</ul>
          )}
          <div className="rad-act">
            <button className="btn" onClick={() => go(`chart/${encodeURIComponent(d.name)}`)}>Chart</button>
            <button className="btn" onClick={onDetails}>Size, ticket and more</button>
          </div>
        </div>
      )}
    </li>
  );
}

type SortKey = 'name' | 'changePct' | 'relPct' | 'turnover' | 'points';

export function Report({ go }: { go: (p: string) => void }) {
  const [s, setS] = useState<State | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [modal, setModal] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: SortKey; up: boolean }>({ k: 'points', up: false });
  const load = async (): Promise<void> => {
    try {
      setS(await api<State>('/report'));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  usePoll(load, s?.running ? 4000 : 30000);
  useEffect(() => { void load(); }, []);
  const run = async (stage: string): Promise<void> => {
    try {
      await api('/report/run', { method: 'POST', body: { stage } });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const r = s?.report ?? null;
  const m = r?.market ?? null;
  const download = (): void => {
    if (!r) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + reportCsv(r)], { type: 'text/csv' }));
    a.download = `morning-report-${r.day}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const rows = (r?.rows ?? [])
    .filter((x) => !q || x.name.includes(q.trim().toUpperCase()))
    .sort((a, b) => (sort.k === 'name' ? a.name.localeCompare(b.name) : (a[sort.k] as number) - (b[sort.k] as number)) * (sort.up ? 1 : -1));
  const th = (k: SortKey, label: string) => <th><button className="link-btn" onClick={() => setSort({ k, up: sort.k === k ? !sort.up : k === 'name' })}>{label}{sort.k === k ? (sort.up ? ' ▲' : ' ▼') : ''}</button></th>;
  const list = (items: Detail[]) => <ul className="rp-list">{items.map((d) => <Item key={d.name} d={d} open={open === d.name} onToggle={() => setOpen(open === d.name ? null : d.name)} onDetails={() => setModal(d.name)} go={go} />)}</ul>;
  const picks = r ? r.picks.map((n) => r.names.find((x) => x.name === n)).filter((x): x is Detail => !!x) : [];
  const others = r ? r.names.filter((x) => !r.picks.includes(x.name)) : [];
  return (
    <div className="page report-page">
      <header className="page-head">
        <div>
          <h1>Morning report</h1>
          <p className="sub">{r ? `${r.day} · first look ${r.stages.first ?? '—'} · screen ${r.stages.shortlist ?? '—'} · full ${r.stages.trade ?? '—'}${r.followedAt ? ` · followed up ${r.followedAt}` : ''}` : 'Runs by itself at 9:21, 9:30 and 9:45 on trading days.'}</p>
        </div>
      </header>
      <div className="rp-bar">
        {RUN.map(([k, l]) => <button key={k} className="btn" disabled={!!s?.running || (k === 'follow' && !r?.stages.trade)} onClick={() => void run(k)}>{l}</button>)}
        <button className="btn" disabled={!r} onClick={download}>Download CSV</button>
        <button className="btn" disabled={!r} onClick={() => window.print()}>Print</button>
        {s?.running && <span className="pill warn" role="status">Working: {s.progress || s.running}</span>}
      </div>
      {err && <p className="banner err" role="alert">{err}</p>}
      {r?.errors.map((e, i) => <p key={i} className="banner" role="status">{e}</p>)}
      {!r && !err && <p className="muted">No report for this day yet. Press a button to run it now.</p>}
      {m && (
        <Card title="Market">
          <div className="rp-stats num">
            {m.indices.map((i) => <div key={i.name}><small>{i.name}{i.zone ? ` · ${i.zone}` : ''}</small><b>{nf(i.price)}</b><span className={tone(i.changePct)}>{signed(i.changePct)}%</span></div>)}
            {m.gift && <div><small>GIFT NIFTY</small><b className={tone(m.gift.changePct)}>{signed(m.gift.changePct)}%</b></div>}
            {m.vix && <div><small>India VIX</small><b>{nf(m.vix.value)}</b><span className={tone(-m.vix.changePct)}>{signed(m.vix.changePct)}%</span></div>}
            <div><small>F&O stocks up / down</small><b><span className="up">{m.advances}</span> / <span className="dn">{m.declines}</span></b></div>
            <div><small>9:15 zones</small><b>{Object.entries(m.zones).map(([z, n]) => `${z} ${n}`).join(' · ')}</b></div>
          </div>
          {m.expiry.length > 0 && <p className="warn-note small-note">Options expiry today: {m.expiry.join(', ')}.</p>}
          {m.events.length > 0 && <p className="small-note"><b>Events today:</b> {m.events.map((e) => `${e.time} ${e.title}`).join(' · ')}</p>}
          {m.headlines.length > 0 && <details className="why"><summary>High-impact headlines ({m.headlines.length})</summary>{m.headlines.map((h, i) => <p key={i} className="small-note">{h}</p>)}</details>}
        </Card>
      )}
      {r?.stages.trade && (
        <>
          <Card title="Passed every check" sub={`at ${r.stages.trade}, at most 5`}>
            {picks.length ? list(picks) : <p>No stock passed every check. Waiting is a valid result.</p>}
          </Card>
          {r.followedAt && (
            <Card title="Did the daily trend matter?" sub={`today's plans, followed to ${r.followedAt}`}>
              <div className="rp-scroll">
                <table className="rp-table num">
                  <thead><tr><th>Plans</th><th>Count</th><th>Target</th><th>Stopped</th><th>Still open</th><th>Not entered</th></tr></thead>
                  <tbody>{followSplit([...r.indices, ...r.names]).map((x) => <tr key={x.label}><td>{x.label}</td><td>{x.total}</td><td>{x.target}</td><td>{x.stopped}</td><td>{x.open}</td><td>{x.none}</td></tr>)}</tbody>
                </table>
              </div>
              <p className="small-note">One day is far too few to conclude anything: compare over weeks.</p>
            </Card>
          )}
          <Card title="Indices">{list(r.indices)}</Card>
          <Card title="Rest of the shortlist" sub={`${others.length} names`}>{list(others)}</Card>
        </>
      )}
      {r && r.rows.length > 0 && (
        <Card title="All F&O stocks" sub={`${rows.length} of ${r.rows.length}, at ${r.stages.trade ?? r.stages.shortlist ?? r.stages.first}`}>
          <input className="set-search" placeholder="Find a stock" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a stock" />
          <p className="small-note">Points add the 9:15 zone, strength against NIFTY and the side of the open (−5 to +5). It is only the first screen: +3 or −3 and enough trading puts a stock in line for the full read.</p>
          <div className="rp-scroll">
            <table className="rp-table num">
              <thead><tr>{th('name', 'Stock')}<th>Price</th>{th('changePct', 'Change')}{th('relPct', 'vs NIFTY')}<th>9:15</th><th>Daily trend</th>{th('turnover', '₹ crore')}{th('points', 'Points')}</tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.name}>
                    <td><a href={`#/chart/${encodeURIComponent(x.name)}`}>{x.name}</a></td>
                    <td>{nf(x.ltp)}</td>
                    <td className={tone(x.changePct)}>{signed(x.changePct)}%</td>
                    <td className={tone(x.relPct)}>{signed(x.relPct)}%</td>
                    <td>{x.zone ?? '—'}</td>
                    <td className={x.trend?.dir ? (x.trend.dir > 0 ? 'up' : 'dn') : ''}>{trendText(x.trend) || '—'}</td>
                    <td>{nfi(x.turnover / 1e7)}</td>
                    <td className={tone(x.points)}>{x.points > 0 ? `+${x.points}` : x.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="small-note">Rules of thumb, not tested and not a forecast. Check results dates and the F&O ban list yourself. Nothing here places an order.</p>
      {modal && <InsightModal name={modal} start="size" onClose={() => setModal(null)} />}
    </div>
  );
}
