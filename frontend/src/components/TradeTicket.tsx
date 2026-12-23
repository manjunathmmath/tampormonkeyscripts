import { useEffect, useState } from 'react';
import { useLive } from '../pages/DashboardPanels';
import { asOfQuery, dayFor, nf, nfi } from '../lib/format';

interface Leg { type: 'CE' | 'PE'; strike: number; symbol: string; premium: number | null }
interface Strikes { name: string; expiry: string; dte: number; spot: number; atm: number; lotSize: number; legs: Leg[] }
interface Gates { v: { call: string; conf: string | null } }

const SHORT: Record<string, string> = { 'NIFTY 50': 'NIFTY', 'NIFTY BANK': 'BANK NIFTY' };
const nm = (name: string): string => SHORT[name] ?? name;

const qs = (name: string, strategy: string): string => `/strikes?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}&strategy=${strategy}`;

function copy(text: string, done: (ok: boolean) => void): void {
  const fallback = (): void => {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    done(ok);
  };
  if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(() => done(true), fallback);
  else fallback();
}

/** what one index's ticket holds: the at-the-money call and put of the expiry the app uses, with the call that matches the app's direction marked */
function useTicket(name: string) {
  const ce = useLive<Strikes>(qs(name, 'long_call'), 30000);
  const pe = useLive<Strikes>(qs(name, 'long_put'), 30000);
  const g = useLive<Gates>(`/focus?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`, 60000).data;
  return { ce: ce.data, pe: pe.data, call: g?.v.call ?? '', err: ce.err ?? pe.err, at: Math.min(ce.at ?? Infinity, pe.at ?? Infinity) };
}

function Row({ name, onCopied, onPick }: { name: string; onCopied: (t: string) => void; onPick: (name: string, symbol: string | null) => void }) {
  const t = useTicket(name);
  const pickSym = t.ce && t.pe ? (t.call === 'LONG' ? t.ce.legs.find((l) => l.type === 'CE')?.symbol : t.call === 'SHORT' ? t.pe.legs.find((l) => l.type === 'PE')?.symbol : undefined) ?? null : null;
  useEffect(() => { onPick(name, pickSym); }, [name, pickSym]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!t.ce || !t.pe) return <div className="tt-row"><b className="tt-name">{nm(name)}</b><span className="muted">{t.err ? `no strikes: ${t.err}` : 'loading the strikes…'}</span></div>;
  const s = t.ce;
  const lc = s.legs.find((l) => l.type === 'CE');
  const lp = t.pe.legs.find((l) => l.type === 'PE');
  const want = t.call === 'LONG' ? 'CE' : t.call === 'SHORT' ? 'PE' : null;
  const leg = (l: Leg | undefined, k: 'CE' | 'PE') => (l ? (
    <button type="button" className={`tt-leg ${k === 'CE' ? 'up' : 'dn'}${want === k ? ' want' : ''}`} onClick={() => copy(l.symbol, (ok) => onCopied(ok ? `Copied ${l.symbol}` : `Could not copy: ${l.symbol}`))} title={`Copy ${l.symbol}`}>
      <b>{k === 'CE' ? 'CALL' : 'PUT'}</b>
      <span className="num">{l.symbol}</span>
      <span className="num tt-px">{l.premium != null ? `₹${nf(l.premium)}` : 'no price'}{l.premium != null && s.lotSize ? ` · ₹${nfi(l.premium * s.lotSize)}/lot` : ''}</span>
      
    </button>
  ) : <span className="muted">no {k} listed</span>);
  return (
    <div className="tt-row">
      <div className="tt-head" title={`spot ${nfi(s.spot)} · ATM ${nfi(s.atm)} · expiry ${s.expiry} (${s.dte} days) · lot ${s.lotSize || '—'}`}>
        <b className="tt-name">{nm(name)}</b>
        <span className={want ? (want === 'CE' ? 'up' : 'dn') : 'muted'}>{t.call === 'LONG' || t.call === 'SHORT' ? t.call : 'no direction'}</span>
        <span className="num muted">ATM {nfi(s.atm)} · {s.expiry.slice(8, 10)}/{s.expiry.slice(5, 7)} · {s.dte}d · lot {s.lotSize || '—'}</span>
        {s.dte <= 0 && <span className="tt-warn" title="Your rule: no expiry-day options.">expiry day</span>}
      </div>
      <div className="tt-legs">{leg(lc, 'CE')}{leg(lp, 'PE')}</div>
    </div>
  );
}

/** The charts on screen, each with its at-the-money call and put to trade (index, commodity or stock), one tap to copy. The app places nothing. */
export function TradeTicket({ names }: { names: string[] }) {
  const shown = [...new Set(names)];
  const [msg, setMsg] = useState('');
  const [picks, setPicks] = useState<Record<string, string | null>>({});
  const say = (t: string): void => { setMsg(t); window.setTimeout(() => setMsg(''), 2500); };
  const chosen = shown.map((n) => picks[n]).filter((x): x is string => !!x);
  return (
    <section className="card tt" aria-label="Trade ticket: at-the-money strikes">
      <header className="tt-top">
        <h3>Trade ticket</h3>
        <span className="muted" title="At-the-money strikes of the expiry the app uses. Tap one to copy its Kite symbol, then paste it in Kite's search. Nothing is ordered.">tap a strike to copy its Kite symbol</span>
        <button type="button" className="btn tt-all" disabled={!chosen.length} onClick={() => copy(chosen.join('\n'), (ok) => say(ok ? `Copied ${chosen.length} symbol${chosen.length > 1 ? 's' : ''}` : 'Could not copy'))} title="Copies the strike that matches the app's call for each index that has one">Copy the {chosen.length || ''} matching</button>
        {msg && <span className="tt-msg" role="status">{msg}</span>}
      </header>
      {shown.map((n) => <Row key={n} name={n} onCopied={say} onPick={(name, sym) => setPicks((p) => (p[name] === sym ? p : { ...p, [name]: sym }))} />)}
    </section>
  );
}
