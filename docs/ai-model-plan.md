# AI model plan: save everything now, train later

Status: step 1 BUILT 2026-12-14 (live recorder, Recorder page, downloads, Python training scripts in `ai/`); no backfill (decided by the user). Written 2026-12-14. It replaces `ai-data-plan.md`. The old browser recorder and its saved days are not used; recording is built in the new backend (`backend/`).

## 1. Goal

Predict, for NIFTY 50, BANK NIFTY and SENSEX, each on its own and as a combination, the same things the app predicts today (direction, whether the plan works, which level is reached), but from a model trained on the saved history instead of hand-written rules. The model is a second opinion shown beside the rules. It never places an order and is shown only if it beats the rules on data it has not seen.

## 2. What the app predicts today (the rules the model must match or beat)

| Prediction | Where it lives | What it says |
|---|---|---|
| Master Consensus | `marketdata/consensus.ts` | GO LONG / GO SHORT / WAIT from independent signal groups (net, groups agreeing, confidence) |
| Final Verdict | `marketdata/decisions.ts` | consensus + 9:15 plan + level decision, with live-context downgrade |
| Probable trade | `marketdata/outlook.ts`, `engine/outlook.ts` | direction, entry, stop, T1, T2, R:R from support/resistance zones; held for the day |
| 9:15 combo / Predict | `marketdata/combo.ts` | the three index zones (AST/ASO/B-W/BSO/BST) give a strategy and a backtested win rate |
| Index sync | `marketdata/indexSync.ts` | the three indices read together: enter when all agree, exit on stop, target or 2 of 3 against |
| Level probability | `marketdata/levelProb.ts` | chance of reaching ASO, AST, VIXU, BSO, BST, VIXL today |
| Entry odds / index odds | `entryOdds.ts`, `indexOdds.ts` | how often similar setups reached T1 before the stop; bounce/pullback odds on daily history |
| Positional | `positional.ts`, `dailyView.ts` | Weinstein stage, trend template, momentum on daily candles |

## 2b. What the new app saves today

Saved: past-day candles (fetched from Kite once, kept on disk); one score point per refresh (`score_hist_<day>`: total, leading, signal); the per-slot score series of finished days; the Index sync signal log; 9:15 combo rows; the positional-odds log; journal, price alerts, tracking, watchlist; news items (latest 120) and events; macro and volatility index readings; the MCX gap log.

Not saved (computed live, then lost): the consensus votes, Final Verdict, Probable-trade plan (the held plan lives only in memory and is lost on restart), level probabilities, the OI/OBV chain and walls, futures remark, Live Context, dead zone, squeeze state, entry odds. Expired option contracts that were not fetched while live cannot be recovered. So today there is no table a model could be trained on.

## 3. Inputs (features) to save

Saved once per 5-minute slot, per index (NIFTY 50, BANK NIFTY, SENSEX), values exactly as the app computes them at that moment:

1. **Price and time:** last, open, previous close, day high/low, VWAP, last completed 5-minute candle, volume, minutes since open, weekday, days to expiry, expiry-day flag, month, holiday proximity.
2. **9:15 block:** the 9:15 close zone, ASO / AST / BSO / BST (open plus/minus the strike steps), distances of price to each, VIXU / VIXL from India VIX, share of the expected day range used.
3. **Combination:** the three zones together (the combo key), combo backtest win rate and sample size, index sync state (each index call, how many agree, guard flag), strongest/weakest index, NIFTY-vs-BANK-vs-SENSEX spreads.
4. **Futures:** remark, score, OI and OI change today, VWAP side, basis.
5. **OI / OBV:** OI/OBV score, OBV flow, PCR (standing and change), max pain and distance, IV skew, ranked OI walls R1/R2/S1/S2 (strike, distance, OBV pressure, eroding flag), OI CHG + OBV agreement, and the raw chain at ATM plus/minus 10 strikes (CE and PE OI, OI change, OBV, IV, LTP).
6. **App signals:** consensus (each group's vote and strength, net, groups agreeing, thin flag), level probabilities (six), dead zone (state, edges, released), squeeze flags, Live Context checks and status, strong support/resistance zones.
7. **Trade plan:** direction, entry, stop, T1, T2, R:R, held-since time, widened/capped flags, plan status (waiting, in zone, past stop, past T1).
8. **Positional:** Weinstein stage, trend template pass count, momentum, EARLY/MID/LATE timing, bounce/pullback odds.
9. **Market-wide:** composite score and its parts, 9:15 breadth and advance/decline (all F&O, NIFTY 50, BANK), India VIX and its change, GIFT NIFTY change, macro backdrop label, crude/gold/silver/USDINR day moves, top-10 weighted-stock impact and who is moving the index.
10. **News and events:** counts of HIGH/MED headlines in the last 1 h and 6 h, minutes to the next HIGH event and its India rating. Headlines themselves are saved raw once a day.
11. **The app's own outputs** (kept separate so the rules can be scored): Final Verdict call and confidence, Probable-trade plan, rule-gate result of the Indices page (pass / fail / warn per rule).

Rule: store what the app showed AND the raw candles it was built from. Derived values can be re-derived later; expired option contracts cannot be fetched again.

## 4. What the model should predict (labels, computed offline from candles after the slot)

Per index, per slot:
- **Direction:** move over the next 30 minutes, 60 minutes and to the close, as up / flat / down with a flat band of 0.25 ATR, plus the move in ATR units.
- **Plan outcome:** if the Probable trade were taken at the slot, did T1 come before the stop (win), the stop before T1 (loss), or neither by 15:15 (open). This scores the plan directly.
- **Level reached:** did price touch ASO, AST, BSO, BST, VIXU, VIXL before the close, and in which order.
- **Day type:** trend day vs range day (body at least 60% of range and range at least 0.5%).

Combination (the three indices together):
- **Combo day outcome:** from the three 9:15 zones, did the day go the way the combo strategy said (close vs 9:20 price) and did all three move the same way.
- **Sync outcome:** if all three agree at the slot, did all three then keep going for the next 60 minutes (this scores Index sync).

Honest caveat: earlier tests in this project found little left of the 9:15 zone effect once the 9:15 candle itself is excluded. The model may confirm that.

## 5. Where the data comes from

Two sources, both in the backend:

1. **Live recorder (new):** a `Recorder` service in `backend/src`, started in `main.ts`. Every 5 minutes, 4 s after the candle closes, it reads the same services the pages read (score, consensus, verdict, outlook, combo, index sync, level probability, OI chain, futures, live context, news counts) through their cached `load()` calls, builds one row per index plus one market row, and appends a line to `data/ai/YYYY-MM-DD.jsonl` (schema-versioned, as-of time and app version on each row, stale flags per input). It also saves, at the end of each day, the raw 5-minute candles (with OI) of every contract used, because expired contracts are removed from Kite. Live data only; no tokens, funds, positions or journal. The recorder must never block or slow a page: it runs after the refresh, catches its own errors and logs them.
2. **Backfill from existing machinery:** the backend can already compute any metric at a past time (`score.load({ name, day, asOf })`). A backfill job replays past days slot by slot from the stored candle cache and writes the same rows. Limits: about 95 days of 5-minute candles at Kite, option chains only for contracts still listed, and expired index weeklies only from the separate `dhan-expired-options` fetch tool.

Storage: about 15 to 20 MB a day raw, about 300 MB a year compressed. Files stay in `data/` (not in git).

## 6. Build order

1. **Row schema and recorder (backend):** define `AiRow` (types shared with tests), build the recorder, write one NSE day, check gaps and sizes. Add a status line to the System page (rows today, last write, gaps).
2. **End-of-day package:** raw candles and final chains per day; nightly manifest (expected vs actual slots, schema version).
3. **MCX session:** same recorder for GOLDM, SILVERM, CRUDEOILM, 09:00 to 23:55. (The same page design will be used for commodities, so the model comes later for them; the first model targets the three indices.)
4. **Backfill job:** replay up to about 95 days.
5. **Dataset builder and labels (Python, offline):** join rows to forward candles, add the labels in section 4, split by day.
6. **Baselines:** always flat, yesterday's direction, momentum, the current consensus, the current Final Verdict, the plan's own win rate. A model has to beat these.
7. **Models:** logistic regression first, then gradient boosting (LightGBM). No deep nets. One model per target, trained on all three indices with the index as a feature, plus a combination model using the three indices' features side by side. Walk-forward validation only (train on earlier days, test on later days, roll forward).
8. **Calibration and report:** are the predicted probabilities honest (a 60% call wins about 60%)? Per-feature importance (are the 9:15 and OI features doing anything?). A report comparing each model with every baseline, after costs for any trade simulation.
9. **Only if it survives:** a "Model view" card on the Indices page (probability and the rules it agrees or disagrees with), served by the backend. Probability only, never an order.

## 7. How many days are enough

Independent samples are roughly the number of trading days, not the number of slots (slots in one day are strongly correlated).

| Days | What it allows |
|---|---|
| 5 to 20 | Check the recorder: gaps, stale inputs, sizes, labels. No conclusions. |
| 60 | First exploratory models for intraday labels, heavy regularisation. Hints only. |
| 120 | First serious test: train about 80 days, test about 40, rolling. |
| 250 | A year: covers budget, results seasons, RBI and Fed cycles. Something worth acting on needs this. |

Backfill of about 95 days gets the price-derived features to the 60-day stage almost immediately; option-chain features need the live recorder or the expired-options tool.

## 8. Risks

- **Look-ahead:** every feature carries its as-of time; labels use only candles after it; walk-forward splits only; the backfill must feed the app logic the data it would have had (the replay already trims candles at the as-of time).
- **Overfitting:** few independent days against 100+ features. Baselines first, regularisation, fewer features, report out-of-sample results only.
- **Drift:** rules change when the app changes. Every row carries the app version, features are added and never renamed.
- **Gaps:** per-day manifest; a missing slot is recorded as missing, never filled.
- **No promise of an edge.** The model may find nothing beyond the rules, and that is a valid result.

## 9. Decisions needed from you

1. Start with the live recorder now (step 1 to 2), or backfill first? Recommended: recorder first, because it is the only way to keep expired option chains.
2. Include the top weighted stocks (about 20 names, compact rows) or only the three indices and commodities?
3. Keep news counts and raw headlines, or market data only?
4. First target: the Probable-trade plan outcome (win / loss), or index direction over 60 minutes? Recommended: plan outcome, because it scores exactly the thing you act on.


## 10. Built so far (2026-12-14)

- `backend/src/marketdata/recorder.ts` + `recorderParts.ts`: every 20 s a tick checks whether a 5-minute slot has closed (NSE trading, real day, token valid, 09:20 to 15:30, at least 6 s after the boundary) and saves it once. One JSON line per entity: the three indices, the top 10 weighted stocks of NIFTY 50 and of BANK NIFTY (compact) and the market. Parts per index: score, consensus, level probability, OI/OBV with walls, max pain and the chain at ATM plus/minus 10, futures, Final Verdict, Probable-trade plan, Live Context, daily stage. Market: composite score and parts, breadth, 9:15 combo, Index sync. File: `data/ai/YYYY-MM-DD.jsonl` on the server. A part that fails is named in the row's `errors`; a slot where nothing could be read is not saved and is retried up to 3 times.
- Recorder page (Setup > Recorder): on/off, slots saved today, gaps, size, JSONL and CSV download per day, all days in one file, Save this slot now (inside 09:20 to 15:30 only).
- `ai/`: `features.py` (rows to a table, labels from the later slots of the same day), `train.py` (walk-forward on later days, compared with the app's consensus and a constant baseline; a model counts only if it beats both by 0.01 log loss), `predict_live.py` (reads the newest slot from the server and prints probabilities). Tested on synthetic random-walk data only: the pipeline runs, and on random data the up/down model correctly does not beat the baselines.
- Labels use the recorded slot prices (5-minute snapshots), so "plan wins" means the first target's price or the stop's price was seen at a later slot first; a touch between slots is missed.
- Not built: the weighted stocks are not used as model features yet (they are recorded for later); a Model view card; running the model on the server.
- MCX recorder (2026-12-18): GOLDM, SILVERM and CRUDEOILM, every 5 minutes 09:05 to 23:55 (179 slots), in `data/ai/mcx/<day>.jsonl`; same Recorder page (NSE / MCX switch). Per commodity: score, consensus, level probability, option chain around the money, futures, the plan and the commodity's own day (strike levels, volatility index). Starts from the day it is deployed; no backfill.
