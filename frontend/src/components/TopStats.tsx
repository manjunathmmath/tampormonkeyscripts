import { useEffect, useRef, type ReactNode } from 'react';
import { asOfQuery, signed, tradingDayNow } from '../lib/format';
import { useLive } from '../pages/DashboardPanels';
import type { Ov } from '../pages/Overview';
import type { BoardsLite } from '../pages/BoardCards';

interface Pred { strat: { outcome: string; level: string }; bullP: number; bearP: number; sidewaysP: number; confidence: number; unvalidated?: boolean }
interface Macro { verdict: { score: number; label: string } }

/** a cell of the top bar; when its figure changes it flashes once, so a moving number catches the eye */
export function Cell({ k, tip, children, href, cls = '' }: { k: string; tip: string; children: ReactNode; href?: string; cls?: string }) {
  const body = useRef<HTMLSpanElement>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const now = el.textContent ?? '';
    if (last.current !== null && last.current !== now) {
      el.classList.remove('flash');
      void el.offsetWidth; // restart the animation
      el.classList.add('flash');
    }
    last.current = now;
  });
  return (
    <a className={`st ${cls}`} title={tip} href={href}>
      <small>{k}</small>
      <span className="st-body" ref={body}>{children}</span>
    </a>
  );
}
const sh = (n: string): string => (n === 'NIFTY 50' ? 'NIFTY' : n === 'NIFTY BANK' ? 'BANK' : n);
type T = 'up' | 'down' | '';
/** A plain word in the colour of its direction, with one supporting figure beside it. */
const Word = ({ t, w, n }: { t: T; w: string; n?: string }) => (
  <>
    <b className={`st-word ${t}`}>{w}</b>
    {n && <span className="st-note num">{n}</span>}
  </>
);
const side = (v: number, edge: number): T => (v >= edge ? 'up' : v <= -edge ? 'down' : '');
interface Sync { at: string; side: number; guard: boolean; states: { name: string; dir: number }[] }
const dirWord = (d: number): string => (d > 0 ? 'Long' : d < 0 ? 'Short' : 'Wait');
const title = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();

/** The day at a glance in the top bar: one word per question, the detail in the hover text. */
export function TopStats({ lead }: { lead?: ReactNode }) {
  const day = tradingDayNow();
  const o = useLive<Ov>(`/overview?day=${day}${asOfQuery()}`, 60000, true).data;
  const b = useLive<BoardsLite>(`/boards?day=${day}${asOfQuery()}`, 120000, true).data;
  const p = useLive<Pred>(`/predict?day=${day}${asOfQuery()}`, 120000, true).data;
  const mc = useLive<Macro>(`/macro?day=${day}`, 300000, true).data;
  const sy = useLive<Sync>('/insight/indexsync', 60000, true).data;
  const longs = sy?.states.filter((x) => x.dir > 0).length ?? 0;
  const shorts = sy?.states.filter((x) => x.dir < 0).length ?? 0;
  const m = o?.market;
  const trend = b?.trend ?? [];
  const bullAvg = trend.length ? trend.reduce((a, t) => a + t.bullPct, 0) / trend.length : 0;
  const wtc = b?.wtc ?? [];
  const wUp = wtc.filter((w) => w.netScore > 0).length;
  const all = m?.adCounts.all;
  const share = all && all.a + all.d > 0 ? all.a / (all.a + all.d) : null;
  const ms = mc?.verdict.score ?? 0;
  return (
    <>
      <div className="st-grp" aria-label="Market">
        {sy && (
          <Cell k="Index sync" href="#/planboard" tip={`NIFTY 50, BANK NIFTY and SENSEX read together (${sy.at}). Entry only when all three agree.\n${sy.states.map((x) => `${sh(x.name)}: ${dirWord(x.dir)}`).join('\n')}\nClick to open the Plan board.`}>
            <Word
              t={!sy.guard && sy.side ? (sy.side > 0 ? 'up' : 'down') : ''}
              w={sy.guard ? 'No trade' : sy.side ? `All ${dirWord(sy.side).toLowerCase()}` : 'Wait'}
              n={sy.guard ? 'market guard' : sy.side ? '3 of 3' : longs || shorts ? `${Math.max(longs, shorts)} of 3 ${longs >= shorts ? 'long' : 'short'}` : 'no direction'}
            />
          </Cell>
        )}
        {m && (
          <Cell k="Market" tip={`Composite score ${signed(m.score, 2)} · ${m.signal} · leading signals ${signed(m.leading, 2)}. The scale is about -20 to +20.`}>
            <Word t={/SELL/i.test(m.signal) ? 'down' : /BUY/i.test(m.signal) ? 'up' : ''} w={title(m.signal)} n={signed(m.score, 1)} />
          </Cell>
        )}
        {trend.length > 0 && (
          <Cell k="Index trend" tip={`Average bullish share of the signals across the indices: ${Math.round(bullAvg)}%. Not a measured probability.\n${trend.map((t) => `${t.name}: ${t.verdict} · ${Math.round(t.bullPct)}% bull · confidence ${Math.round(t.confidence)}`).join('\n')}`}>
            <Word t={bullAvg >= 60 ? 'up' : bullAvg <= 40 ? 'down' : ''} w={bullAvg >= 60 ? 'Bullish' : bullAvg <= 40 ? 'Bearish' : 'Mixed'} n={`${Math.round(bullAvg)}% bull`} />
          </Cell>
        )}
        {all && share != null && (
          <Cell k="Stocks" tip={`All F&O stocks now: ${all.a} at or above their ASO, ${all.d} at or below their BSO.\nNIFTY 50: ${m!.adCounts.nifty.a} / ${m!.adCounts.nifty.d} · BANK NIFTY: ${m!.adCounts.bank.a} / ${m!.adCounts.bank.d}\n9:15 closes (above ASO / below BSO): all ${m!.breakout.all.up} / ${m!.breakout.all.dn}, NIFTY ${m!.breakout.nifty.up} / ${m!.breakout.nifty.dn}, BANK ${m!.breakout.bank.up} / ${m!.breakout.bank.dn}`}>
            <Word t={share >= 0.6 ? 'up' : share <= 0.4 ? 'down' : ''} w={share >= 0.6 ? 'Mostly up' : share <= 0.4 ? 'Mostly down' : 'Split'} n={`${all.a} up · ${all.d} down`} />
          </Cell>
        )}
        {wtc.length > 0 && (
          <Cell k="Heavyweights" cls="st-heavy" tip={`Do the biggest stocks of each index move with it? Weighted score, about -12 to +12.\n${wtc.map((w) => `${sh(w.index)}: ${signed(w.netScore, 1)}`).join('\n')}`}>
            <Word t={wUp === wtc.length ? 'up' : wUp === 0 ? 'down' : ''} w={wUp === wtc.length ? 'Lifting' : wUp === 0 ? 'Dragging' : 'Split'} n={wtc.map((w) => signed(w.netScore, 1)).join(' / ')} />
          </Cell>
        )}
      </div>
      <div className="st-grp" aria-label="Plan and backdrop">
        {p && (
          <Cell k="9:15 plan" tip={`The 9:15 combo plan: ${p.strat.outcome} ${p.strat.level}. Bullish ${Math.round(p.bullP)}% · bearish ${Math.round(p.bearP)}%${p.unvalidated ? ' (no backtest of this combo yet)' : ''}.`}>
            <Word t={/buy/i.test(p.strat.outcome) ? 'up' : /sell/i.test(p.strat.outcome) ? 'down' : ''} w={p.strat.outcome} />
          </Cell>
        )}
        {mc && (
          <Cell k="Global backdrop" tip={`Macro backdrop: ${mc.verdict.label} · ${signed(ms, 1)}. The scale is about -4 to +4.`}>
            <Word t={side(ms, 1.5)} w={side(ms, 1.5) === 'up' ? 'Helping' : side(ms, 1.5) === 'down' ? 'Against' : 'Neutral'} n={signed(ms, 1)} />
          </Cell>
        )}
        {lead}
      </div>
    </>
  );
}
