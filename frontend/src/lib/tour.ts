/** The guided walkthrough, in the order a new person should meet the app. The same text drives the tour bar and the printed handout. */
export interface Step {
  page: string;
  part: string;
  title: string;
  what: string;
  look: string[];
  try: string;
}

export const TOUR: Step[] = [
  { part: 'Before the market', page: 'chart', title: 'What this app is', what: 'It reads the market from Kite and works out calls, levels and plans. It never places an order.', look: ['Every level is something to look at, not an instruction.', 'The rules have not been proven. The app keeps records so you can find out which ones work.'], try: 'Find the menu: Trade, My book, Market, Review and Setup. Tap a name to open or fold it. On a phone the rest is under More.' },
  { part: 'Before the market', page: 'system', title: 'Log in to Kite', what: 'Kite\'s login expires every day, so this is the first job each morning.', look: ['The token shows as valid after you log in.', 'Connection, instruments and live feed should all be working.'], try: 'Point at "Log in to Kite". Without it the screens have no fresh data.' },
  { part: 'Before the market', page: 'settings', title: 'Your own numbers', what: 'Capital, risk per trade, expiries and Telegram live here.', look: ['Option tickets stay inside the loss limit you set here.', 'Trading days left blank means the latest trading day.'], try: 'Check the capital and risk values are really yours.' },
  { part: 'Before the market', page: 'news', title: 'News and events', what: 'Scheduled events and headlines that can move the market.', look: ['HIGH events: decide in advance whether to stand aside.', 'A tag says what to watch, never which way.'], try: 'Open the next HIGH event and note its time.' },
  { part: 'Reading the market', page: 'dashboard', title: 'Dashboard', what: 'The whole market: score, index calls, breadth, what is moving the index.', look: ['Act on a side only when the market score and the index call agree.', 'Heavyweight stocks show who is really moving the index.'], try: 'Find whether NIFTY and BANK NIFTY point the same way.' },
  { part: 'Reading the market', page: 'scanner', title: '9:15 Scanner', what: 'Where each name\'s first 5-minute candle closed.', look: ['AST and ASO are above the open\'s levels, BSO and BST below.', 'B/W means in between: no lean from this.'], try: 'Find the strongest and weakest names of the day.' },
  { part: 'Taking a trade', page: 'chart', title: 'Chart View', what: 'Charts with levels, option walls, the plan and its status.', look: ['Entry, stop and targets are drawn on the chart.', 'The status strip warns when the trade is going against you or the trend changes.', 'SKIP means target 1 is smaller than the risk.'], try: 'Read the five entry checks under a plan. Press "I am in" only when following a paper or real entry.' },
  { part: 'Taking a trade', page: 'planboard', title: 'Plan board', what: 'Every plan on one page: commodities and the strongest 9:15 stocks.', look: ['Cards with the most checks passed come first.', 'The first read takes a few minutes.'], try: 'Filter to the entry zone only.' },
  { part: 'Taking a trade', page: 'desk', title: 'Terminal', what: 'Everything about one name on one screen.', look: ['Left: names. Middle: chart and open interest. Right: checks and plan.'], try: 'Switch between an index, a stock and a commodity.' },
  { part: 'Taking a trade', page: 'strikes', title: 'Options (strikes)', what: 'Which strategy and strikes fit the view, and what they can lose.', look: ['Read the maximum loss before anything else.', 'Unhedged selling has unlimited loss.'], try: 'Search NIFTY 50 and read the risk line.' },
  { part: 'Other styles', page: 'swing', title: 'Swing trades', what: 'A few stocks worth a look over days, from daily candles.', look: ['Only STRONG BUY and STRONG SELL, without late or stretched ones.', '"No longer qualifies" means check your stop.'], try: 'Open one pick on the chart before believing it.' },
  { part: 'Other styles', page: 'positional', title: 'Positional screener', what: 'The full daily-candle view of any group of stocks.', look: ['EARLY, MID or LATE says how far a move has gone.', 'It is not a same-day signal.'], try: 'Scan NIFTY 50 and sort by conviction.' },
  { part: 'After the trade', page: 'positions', title: 'Positions', what: 'What you hold, read from Kite, beside today\'s plan.', look: ['A warning means a position bets against the plan.'], try: 'Nothing can be changed here: close trades in Kite.' },
  { part: 'After the trade', page: 'journal', title: 'Journal', what: 'Your trades, why you took them and what they add up to.', look: ['Import from Kite on the same day.', 'Mark any trade that broke a rule, win or lose.'], try: 'Add one trade by hand.' },
  { part: 'After the trade', page: 'scorecard', title: 'Scorecard', what: 'What the plans and warnings actually did, from the recorder.', look: ['Results are in units of risk, before costs.', 'A few days prove nothing.'], try: 'Compare "left alone" with "left at the warning".' },
  { part: 'After the trade', page: 'help', title: 'The daily routine', what: 'Morning: log in, events. After 9:20: Today and Indices. Before a trade: the checks. After: Journal.', look: ['Never an expiry-day option, never a position overnight.', 'Stop at your own loss limit.', 'Search Help for any word you did not know.'], try: 'Have the learner describe the routine back to you.' },
];

export const TOUR_KEY = 'groot.tour';
export const startTour = (at = 0): void => { window.dispatchEvent(new CustomEvent('groot:tour', { detail: at })); };

export function printTour(): void {
  const w = window.open('', '_blank');
  if (!w) return;
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let part = '';
  const body = TOUR.map((s, i) => {
    const head = s.part !== part ? `<h2>${esc((part = s.part))}</h2>` : '';
    return `${head}<section><h3>${i + 1}. ${esc(s.title)}</h3><p>${esc(s.what)}</p><ul>${s.look.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p><b>Try:</b> ${esc(s.try)}</p></section>`;
  }).join('');
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Groot walkthrough</title><style>body{font:14px/1.5 system-ui,sans-serif;max-width:720px;margin:24px auto;padding:0 16px}section{break-inside:avoid}h2{border-bottom:1px solid #999}h3{margin-bottom:4px}p,ul{margin:4px 0}</style><h1>Groot: walkthrough</h1>${body}`);
  w.document.close();
  w.focus();
  w.print();
}
