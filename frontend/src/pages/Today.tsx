import { useLive } from './DashboardPanels';
import { INDICES, label, useBoard, useRead, type Line } from './NowBoard';
import { SideStrength } from '../components/SideStrength';
import { nf, nfi, signed, tone } from '../lib/format';
import { whatChanges } from '../lib/now';
import { stance } from '../lib/stance';
import { entryVerdict } from '../lib/entryCheck';
import { api } from '../api';
import { useOnDemand } from '../lib/refresh';
import { asOfQuery, dayFor } from '../lib/format';
import { useState } from 'react';
import type { Health } from '../api';

interface AlertRow { id: number; at: number; name: string; kind: string; title: string; text: string; clearedAt: number | null }
interface Tally { plans: number; entered: number; target: number; stopped: number; open: number; avgR: number | null; totalR: number }
interface Card { all: Tally; days: number }

const hm = (ms: number): string => new Date(ms + 19800000).toISOString().slice(11, 16);
const rr = (x: number | null): string => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(1)}R`);

/** Can I trade, what is each index saying, what just changed, is it working: one screen, top to bottom. */
export function Today() {
  const board = useBoard(INDICES);
  const health = useLive<Health>('/health', 30000, true).data;
  const alerts = useLive<{ alerts: AlertRow[] }>('/alerts?since=0', 20000, true).data?.alerts ?? [];
  const score = useLive<Card>('/scorecard', 120000, true).data;

  const stops: string[] = [];
  if (health && health.kite.token !== 'valid') stops.push(`Kite login is ${health.kite.token}`);
  if (health && health.problems.length) stops.push(...health.problems.slice(0, 2));
  if (!board.nseOpen && !board.mcxFirst) stops.push('Markets are closed');
  const vix = board.vix;
  const vixChg = vix && vix.prev ? ((vix.ltp - vix.prev) / vix.prev) * 100 : null;
  const blocked = stops.length > 0;

  return (
    <div className={`page today${blocked ? ' is-blocked' : ''}`}>
      <section className={`today-gate ${blocked ? 'bad' : 'ok'}`} aria-label="Can I trade today">
        <b>{blocked ? 'Not now' : 'Ready'}</b>
        <span>{blocked ? stops.join(' · ') : `${board.nseOpen ? 'NSE open' : 'MCX open'} · data connected`}</span>
        {vix && <span className="num">India VIX {nf(vix.ltp)}{vixChg != null && <i className={tone(vixChg)}> {signed(vixChg)}%</i>}{vix.ltp > 18 ? ' · high' : ''}</span>}
        <span className="muted">{board.up + board.down > 0 ? `${board.up} stocks up · ${board.down} down` : ''}</span>
      </section>

      <div className="today-cards">
        {INDICES.map((n) => <TodayCard key={n} name={n} line={board.lines[n]} />)}
      </div>

      <div className="today-lower">
        <section className="card today-feed">
          <header className="panel-head"><h3>What changed</h3><a className="muted" href="#/news">News</a></header>
          {alerts.length === 0 ? <p className="muted">Nothing yet today. Plan changes, entries, targets, stops and squeeze alerts appear here.</p> : (
            <ul>
              {[...alerts].reverse().slice(0, 12).map((a) => (
                <li key={a.id}><time className="num">{hm(a.at)}</time><div><b>{a.title}</b><span>{a.text}</span></div></li>
              ))}
            </ul>
          )}
        </section>

        <section className="card today-score">
          <header className="panel-head"><h3>Is it working?</h3><a className="muted" href="#/scorecard">Scorecard</a></header>
          {!score || score.all.plans === 0 ? <p className="muted">The scorecard fills as the recorder saves plans.</p> : (
            <>
              <dl className="num">
                <div><dt>Plans</dt><dd>{score.all.plans}</dd></div>
                <div><dt>Entered</dt><dd>{score.all.entered}</dd></div>
                <div><dt>Target</dt><dd className="up">{score.all.target}</dd></div>
                <div><dt>Stopped</dt><dd className="dn">{score.all.stopped}</dd></div>
                <div><dt>Still open</dt><dd>{score.all.open}</dd></div>
                <div><dt>Total</dt><dd className={tone(score.all.totalR)}>{rr(score.all.totalR)}</dd></div>
              </dl>
              {score.all.entered < 30 && <p className="muted small-note">Under about 30 entered plans these numbers move a lot.</p>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** the market-wide guard the chart's entry check also reads */
function useGuard(name: string): boolean | null {
  const [g, setG] = useState<boolean | null>(null);
  useOnDemand(async () => {
    const o = await api<{ marketSignal: string }>(`/finalverdict?name=${encodeURIComponent(name)}&day=${dayFor(name)}${asOfQuery()}`).catch(() => null);
    setG(o ? o.marketSignal === 'NO TRADE' : null);
  }, [name]);
  return g;
}

function TodayCard({ name, line }: { name: string; line?: Line }) {
  const { c, price, chg, near, call, t, plan, f } = useRead(name, line);
  const guard = useGuard(name);
  const dir = plan?.long ? 1 : -1;
  // the same five checks the chart's ENTRY chip uses
  const act = plan && price != null && c ? entryVerdict({ long: plan.long, entry: plan.entryPx, stop: plan.stop, t1: plan.t1?.price ?? null, price, call, candle: line?.candle ?? null, deadZone: !!c.deadZoneBand && !c.deadZoneBand.broken, guard, tooFar: plan.tooFar }) : null;
  return (
    <article className={`nb-card today-card ${t}`}>
      <header>
        <a href={`#/chart/${encodeURIComponent(name)}`} title="Open the chart">{label(name)}</a>
        <span className="num">{price != null ? nf(price) : '—'} {chg != null && <i className={tone(chg)}>{signed(chg)}%</i>}</span>
      </header>
      <div className={`today-do ${act ? act.tone : 'flat'}`}>
        <small>What to do</small>
        <b>{act ? act.title : t === 'flat' ? 'DO NOTHING' : 'WAIT'}</b>
        <span>{act ? act.text : t === 'flat' ? 'The signals do not agree, so there is no trade. Check again later.' : 'There is no plan yet. Wait for one.'}</span>
      </div>
      <div className="nb-call">{(() => { const st = stance(c as never); return <span className={`call big ${st?.tone ?? t}`} title={st?.hint}>{st?.label ?? (call || '…')}</span>; })()}{c && <small>{c.agree} of {c.voting} signal groups agree</small>}</div>
      {c && <SideStrength cons={c} />}
      {plan && (
        <ol className="today-ladder num" aria-label="Plan ladder">
          {[
            plan.t2 ? { k: 'Target 2', v: plan.t2.price, c: 'up' } : null,
            plan.t1 ? { k: 'Target 1', v: plan.t1.price, c: 'up' } : null,
            { k: plan.long ? 'Buy near' : 'Sell near', v: plan.entryPx, c: '' },
            { k: 'Stop', v: plan.stop, c: 'dn' },
            price != null ? { k: 'Price now', v: price, c: 'px' } : null,
          ]
            .filter((x): x is { k: string; v: number; c: string } => !!x)
            .sort((x, y) => y.v - x.v)
            .map((x) => <li key={x.k} className={x.c}><span>{x.k}</span><b>{nfi(Math.round(x.v))}</b></li>)}
        </ol>
      )}
      {c && <p className="nb-change"><b>Changes if:</b> {whatChanges({ call, band: c.deadZoneBand, res: near.res, sup: near.sup, stop: plan?.stop ?? null }, f)}</p>}
    </article>
  );
}
