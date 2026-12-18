import { useState } from 'react';
import { BASE, api, getSecret } from '../api';
import { Card, useLive } from './DashboardPanels';

interface DayInfo { day: string; bytes: number; lines: number; slots: number; first: string | null; last: string | null; missing: number }
interface Status {
  enabled: boolean; running: boolean; today: DayInfo | null; expected: number; totalBytes: number; days: DayInfo[]; lastError: string | null;
  last: { slot: string; day: string; ms: number; entities: number; failedParts: number; at: string } | null;
}

const size = (b: number): string => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

async function fetchText(day: string, format: 'jsonl' | 'csv', mcx: boolean): Promise<string> {
  const res = await fetch(`${BASE}/recorder/file?day=${day}&format=${format}${mcx ? '&session=mcx' : ''}`, { headers: { Authorization: `Bearer ${getSecret()}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
function save(text: string, name: string, type: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** What the app has saved for the model, and the files to take to your own computer. */
export function Recorder() {
  const [mcx, setMcx] = useState(false);
  const sq = mcx ? '?session=mcx' : '';
  const st = useLive<Status>(`/recorder/status${sq}`, 10000, true);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const d = st.data;
  const run = async (fn: () => Promise<unknown>, ok: string): Promise<void> => {
    setBusy(true); setMsg('');
    try { await fn(); setMsg(ok); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const one = (day: string, f: 'jsonl' | 'csv'): Promise<void> => run(async () => save(await fetchText(day, f, mcx), `groot-${mcx ? 'mcx-' : ''}${day}.${f}`, f === 'csv' ? 'text/csv' : 'application/x-ndjson'), `Downloaded ${day}.`);
  const all = (): Promise<void> => run(async () => {
    const parts: string[] = [];
    for (const x of [...d!.days].reverse()) parts.push(await fetchText(x.day, 'jsonl', mcx));
    save(parts.join(''), mcx ? 'groot-mcx-all-days.jsonl' : 'groot-all-days.jsonl', 'application/x-ndjson');
  }, 'Downloaded every day in one file.');
  const t = d?.today;
  return (
    <div className="page recorder">
      <header className="ix-top"><h1>Recorder</h1>
        <span className="seg" role="group" aria-label="Market">
          <button type="button" className={!mcx ? 'on' : ''} onClick={() => setMcx(false)}>NSE</button>
          <button type="button" className={mcx ? 'on' : ''} onClick={() => setMcx(true)}>MCX</button>
        </span>
        {d && <span className={`ix-agree${d.enabled ? '' : ' warn'}`} role="status">{d.enabled ? (d.running ? 'Saving a slot now…' : (mcx ? 'Recording every 5 minutes while MCX trades' : 'Recording every 5 minutes while NSE trades')) : 'Recording is off'}</span>}
      </header>
      <p className="small-note muted">Every 5 minutes while NSE trades, the app saves what it reads (the three indices, the top weighted stocks and the market) so a model can be trained on it later. It only reads results the app already has, and it never places an order. Files are kept on the server in <code>data/ai</code>.</p>
      {!d ? <p className="muted">{st.err ? `Recorder: ${st.err}` : 'Reading the recorder…'}</p> : (
        <>
          <Card title="Today" sub={t ? t.day : 'nothing saved yet today'}>
            <div className="rec-stats">
              <div><b className="num">{t ? t.slots : 0}</b><small>of {d.expected} slots saved</small></div>
              <div><b className="num">{t?.last ?? '—'}</b><small>last slot</small></div>
              <div><b className="num">{t ? t.missing : d.expected}</b><small>slots left or missed, of {d.expected}</small></div>
              <div><b className="num">{size(d.totalBytes)}</b><small>all days together</small></div>
              <div><b className="num">{d.last ? `${(d.last.ms / 1000).toFixed(1)} s` : '—'}</b><small>last slot took{d.last && d.last.failedParts ? `, ${d.last.failedParts} parts failed` : ''}</small></div>
            </div>
            {d.lastError && <p className="dn small-note">Last problem: {d.lastError}</p>}
            <div className="rec-actions">
              <span className="seg" role="group" aria-label="Recording">
                <button type="button" className={d.enabled ? 'on' : ''} disabled={busy} onClick={() => void run(() => api(`/recorder/enabled${sq}`, { method: 'POST', body: { on: true } }), 'Recording is on.')}>On</button>
                <button type="button" className={!d.enabled ? 'on' : ''} disabled={busy} onClick={() => void run(() => api(`/recorder/enabled${sq}`, { method: 'POST', body: { on: false } }), 'Recording is off.')}>Off</button>
              </span>
              <button type="button" className="btn" disabled={busy || d.running} onClick={() => void run(async () => { const r = await api<{ saved: boolean }>(`/recorder/now${sq}`, { method: 'POST' }); if (!r.saved) throw new Error('This slot is already saved.'); }, 'Saved the current slot.')}>Save this slot now</button>
              {msg && <span className="small-note muted" role="status">{msg}</span>}
            </div>
          </Card>
          <Card title="Saved days" sub="download to your computer">
            {d.days.length === 0 ? <p className="muted">Nothing is saved yet. The first rows appear after the first 5-minute candle closes on a trading day (MCX 09:05, NSE 09:20).</p> : (
              <>
                <table className="optc rec-days">
                  <thead><tr><th>Day</th><th>Slots</th><th>Not saved</th><th>First</th><th>Last</th><th>Size</th><th>Download</th></tr></thead>
                  <tbody>
                    {d.days.map((x) => (
                      <tr key={x.day}>
                        <td>{x.day}</td><td className="num">{x.slots}</td><td className={`num ${x.missing > 5 ? 'warn' : ''}`}>{x.missing}</td><td className="num">{x.first ?? '—'}</td><td className="num">{x.last ?? '—'}</td><td className="num">{size(x.bytes)}</td>
                        <td className="rec-dl"><button type="button" className="link-btn" disabled={busy} onClick={() => void one(x.day, 'jsonl')} title="Everything, one JSON object per line (for the model)">JSONL</button> · <button type="button" className="link-btn" disabled={busy} onClick={() => void one(x.day, 'csv')} title="Numbers and words in a flat table (opens in Excel)">CSV</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p><button type="button" className="btn" disabled={busy} onClick={() => void all()}>Download all days (one JSONL file)</button></p>
              </>
            )}
          </Card>
          <p className="small-note muted">JSONL keeps everything, including the option chain around the money. CSV is a flat table of the numbers and words (lists such as the chain stay in the JSONL). A slot is saved once; a part that could not be read is listed in the row's <code>errors</code>. To build a model from these files see <code>docs/ai-model-plan.md</code>.</p>
        </>
      )}
    </div>
  );
}
