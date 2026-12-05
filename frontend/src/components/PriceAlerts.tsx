import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';

interface Row { id: string; name: string; op: 'above' | 'below'; price: number; note: string; firedAt: number | null; ltp: number | null; awayPct: number | null }
interface View { alerts: Row[]; names: string[] }

/** Your own price levels. One alert each, in the bell (and Telegram when that switch is on). Nothing is traded. */
export function PriceAlerts() {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ name: '', op: 'above', price: '', note: '' });
  const load = (): Promise<void> => api<View>('/pricealerts').then(setV).catch((e: Error) => setErr(e.message));
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(t);
  }, []);
  const add = (e: FormEvent): void => {
    e.preventDefault();
    api('/pricealerts', { method: 'POST', body: f })
      .then(() => { setErr(null); setF({ ...f, price: '', note: '' }); return load(); })
      .catch((x: Error) => setErr(x.message));
  };
  const remove = (id: string): void => { void api(`/pricealerts?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).then(load).catch((x: Error) => setErr(x.message)); };
  return (
    <section className="card pa-card">
      <div className="card-head"><h2>Price alerts</h2><span className="muted">{v ? `${v.alerts.filter((a) => !a.firedAt).length} waiting` : ''}</span></div>
      <p className="muted small-note">Checked every few seconds against the live feed during market hours. Each fires once. Telegram gets it too when "Send squeeze alerts to Telegram" is on in Settings.</p>
      <form className="pa-form" onSubmit={add}>
        <input aria-label="Name" placeholder="Name, e.g. NIFTY 50" list="pa-names" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <select aria-label="Above or below" value={f.op} onChange={(e) => setF({ ...f, op: e.target.value })}><option value="above">goes above</option><option value="below">goes below</option></select>
        <input aria-label="Price" placeholder="Price" type="number" step="any" min="0" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
        <input aria-label="Note" placeholder="Note (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button type="submit" className="btn primary">Add alert</button>
        <datalist id="pa-names">{v?.names.map((n) => <option key={n} value={n} />)}</datalist>
      </form>
      {err && <p className="banner err">{err}</p>}
      {v && !v.alerts.length && <p className="muted">No price alerts yet.</p>}
      {v?.alerts.map((a) => (
        <div key={a.id} className={`pa-row${a.firedAt ? ' done' : ''}`}>
          <b>{a.name}</b>
          <span className="num">{a.op} {a.price.toLocaleString('en-IN')}</span>
          <span className="num muted">{a.firedAt ? `fired ${new Date(a.firedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : a.ltp == null ? 'no live price' : `now ${a.ltp.toLocaleString('en-IN')} (${a.awayPct! > 0 ? '+' : ''}${a.awayPct}%)`}</span>
          <span className="muted pa-note">{a.note}</span>
          <button type="button" className="btn" onClick={() => remove(a.id)} aria-label={`Remove the ${a.name} alert`}>Remove</button>
        </div>
      ))}
    </section>
  );
}
