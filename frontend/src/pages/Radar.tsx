import { useState } from 'react';
import { InsightModal } from '../components/Insights';
import { Loading, useLive } from './DashboardPanels';
import { asOfQuery, nf, nfi, signed } from '../lib/format';

interface Row {
  name: string; state: 'AT' | 'NEAR' | 'WAITING' | 'NO PLAN'; spot: number | null; long: boolean | null; entry: number | null; stop: number | null; t1: number | null;
  distance: number | null; distancePct: number | null; rr: number | null; agree: string | null; why: string | null;
}
const BASE = ['NIFTY 50', 'NIFTY BANK', 'SENSEX', 'GOLDM', 'SILVERM', 'CRUDEOILM', 'NATGASMINI'];
const KEY = 'groot.radar.extra';

const read = (k: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** Every name you follow, sorted by how close price is to its plan's entry. */
export function Radar({ go }: { go: (p: string) => void }) {
  const [extra, setExtra] = useState<string[]>(() => read(KEY));
  const [add, setAdd] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  // the indices and main commodities, the names pinned in Chart View, and any added here
  const names = [...new Set([...BASE, ...read('groot.cv.pins'), ...extra])].slice(0, 24);
  const { data, err } = useLive<{ rows: Row[] }>(`/insight/radar?names=${encodeURIComponent(names.join(','))}${asOfQuery()}`, 45000, true);
  const keep = (n: string[]): void => {
    setExtra(n);
    try {
      localStorage.setItem(KEY, JSON.stringify(n));
    } catch {
      /* not remembered */
    }
  };
  return (
    <div className="page radar-page">
      <header className="page-head">
        <div>
          <h1>Setup radar</h1>
          <p className="sub">Closest to a plan entry first. At = within 0.15% of the entry, near = within 0.5%.</p>
        </div>
        <form className="radar-add" onSubmit={(e) => { e.preventDefault(); const n = add.trim().toUpperCase(); if (n && !names.includes(n)) keep([...extra, n]); setAdd(''); }}>
          <input placeholder="Add a name, e.g. RELIANCE" value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Add a name" />
          <button className="btn" disabled={!add.trim()}>Add</button>
        </form>
      </header>
      {!data ? <Loading what="the radar" err={err} /> : (
        <ul className="radar">
          {data.rows.map((r) => (
            <li key={r.name} className={`rad s-${r.state.replace(' ', '')}`}>
              <div className="rad-head">
                <b>{r.name}</b>
                <span className="rad-state">{r.state}</span>
                {r.long != null && <span className={`call ${r.long ? 'up' : 'dn'}`}>{r.long ? 'LONG' : 'SHORT'}</span>}
                {extra.includes(r.name) && <button className="link-btn" onClick={() => keep(extra.filter((x) => x !== r.name))} aria-label={`Remove ${r.name}`}>×</button>}
              </div>
              {r.entry != null ? (
                <>
                  <p className="rad-dist num">{r.state === 'AT' ? 'At the entry' : <>{nf(Math.abs(r.distance!))} points {r.distance! > 0 ? 'above' : 'below'} the entry <small>({signed(r.distance! > 0 ? r.distancePct! : -r.distancePct!, 2)}%)</small></>}</p>
                  <p className="rad-nums num muted">Price {nfi(r.spot!)} · entry {nfi(r.entry)} · stop {nfi(r.stop!)}{r.t1 != null ? ` · T1 ${nfi(r.t1)}` : ''}{r.rr != null ? ` · R:R ${r.rr.toFixed(1)}` : ''}{r.agree ? ` · signals ${r.agree}` : ''}</p>
                </>
              ) : <p className="muted">{r.why ?? 'No plan.'}</p>}
              <div className="rad-act">
                <button className="btn" onClick={() => go(`chart/${encodeURIComponent(r.name)}`)}>Chart</button>
                <button className="btn" onClick={() => setOpen(r.name)}>Details</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="small-note">Turn on the entry alert in Settings to get a message when an index or GOLDM, SILVERM, CRUDEOILM or NATGASMINI reaches its entry. Closeness is not quality: read the plan before acting. Nothing places an order.</p>
      {open && <InsightModal name={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
