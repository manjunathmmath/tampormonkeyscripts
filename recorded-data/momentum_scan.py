"""Momentum + "buy above" scan, tested on about 5 years of NIFTY 500 daily candles (Yahoo).  Rules were fixed before any result was seen.
Usage: python momentum_scan.py [cache folder]   (the folder keeps downloaded prices; a rerun is quick)"""
import concurrent.futures as cf, csv, datetime as dt, io, json, os, statistics as st, sys, tempfile, urllib.parse, urllib.request
sys.stdout.reconfigure(encoding='utf-8')
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), 'momentum_px')
os.makedirs(CACHE, exist_ok=True)
UA = {'User-Agent': 'Mozilla/5.0'}
COST = 0.25          # % per round trip
WAIT, HOLD = 3, 20   # days to reach the trigger, days to hold at most

def get(url): return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
def candles(sym):
    f = os.path.join(CACHE, sym.replace('^', '_') + '.json')
    if not os.path.exists(f):
        try:
            r = json.loads(get(f'https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?range=6y&interval=1d'))['chart']['result'][0]
            q = r['indicators']['quote'][0]
            rows = [(dt.datetime.utcfromtimestamp(t + 19800).strftime('%Y-%m-%d'), o, h, l, c, v or 0)
                    for t, o, h, l, c, v in zip(r['timestamp'], q['open'], q['high'], q['low'], q['close'], q['volume']) if o and h and l and c]
        except Exception: return []
        json.dump(rows, open(f, 'w'))
    return json.load(open(f))

lf = os.path.join(CACHE, 'n500.csv')
if not os.path.exists(lf): open(lf, 'wb').write(get('https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv'))
names = [r['Symbol'] + '.NS' for r in csv.DictReader(io.StringIO(open(lf, encoding='utf-8-sig').read()))]
with cf.ThreadPoolExecutor(6) as ex: data = dict(zip(names, ex.map(candles, names)))
data = {k: v for k, v in data.items() if len(v) > 260}
nifty = candles('^NSEI')
up_market = {nifty[i][0]: nifty[i][4] > sum(x[4] for x in nifty[i - 199:i + 1]) / 200 for i in range(199, len(nifty))}

# exits: name -> (target %, stop %)
EXITS = {'their style: target +2%, stop -4%': (2, 4), 'target +8%, stop -4%': (8, 4), 'no target, stop -8%, 20 days': (None, 8)}

def trade(x, i, entry, target, stop):
    """result % of one trade entered on day i; the stop is counted first when both are inside one day"""
    for k in range(i, min(i + HOLD, len(x))):
        _, o, h, l, c, _ = x[k]
        sp = entry * (1 - stop / 100)
        if l <= sp: return 100 * ((min(o, sp) if k > i else sp) / entry - 1)
        if target and h >= entry * (1 + target / 100): return 100 * ((max(o, entry * (1 + target / 100)) if k > i else entry * (1 + target / 100)) / entry - 1)
    if i + HOLD > len(x): return None
    return 100 * (x[i + HOLD - 1][4] / entry - 1)

res = {}   # (group, exit) -> list of (date, result)
for sym, x in data.items():
    c = [r[4] for r in x]; v = [r[5] for r in x]
    busy = {}
    for d in range(200, len(x) - 1):
        value = sum(c[k] * v[k] for k in range(d - 20, d)) / 20
        if value < 1e7: continue
        avgv = sum(v[d - 20:d]) / 20
        trend = c[d] > sum(c[d - 49:d + 1]) / 50 and c[d] > sum(c[d - 199:d + 1]) / 200
        picked = trend and c[d] / c[d - 5] > 1.03 and c[d] / c[d - 1] > 1.02 and avgv and v[d] > 1.5 * avgv
        groups = [g for g, on in (('SCAN', picked), ('ALL days (no filter)', d % 5 == 0), ('trend only (above 50 and 200 day)', trend and d % 5 == 0)) if on]
        if not groups: continue
        trig = x[d][2]
        e = next((k for k in range(d + 1, min(d + 1 + WAIT, len(x))) if x[k][2] > trig), None)
        if e is None: continue
        entry = max(x[e][1], trig)
        for g in groups:
            if g == 'SCAN':
                if d <= busy.get(g, -1): continue
                busy[g] = d + 10      # one call per share per 10 days
            for name, (t, s) in EXITS.items():
                r = trade(x, e, entry, t, s)
                if r is not None: res.setdefault((g, name), []).append((x[e][0], r - COST))

def line(label, rows):
    if not rows: return print(f'  {label:36} no trades')
    r = [a for _, a in rows]
    w = [a for a in r if a > 0]; l = [a for a in r if a <= 0]
    print(f'  {label:36}{len(r):7}{100 * len(w) / len(r):7.0f}%{st.mean(r):+8.2f}%{st.mean(w) if w else 0:+8.2f}%{st.mean(l) if l else 0:+8.2f}%')

dates = sorted({d for rows in res.values() for d, _ in rows})
print(f'{len(data)} shares, trades from {dates[0]} to {dates[-1]}. Costs of {COST}% per trade taken off.')
head = f'  {"":36}{"trades":>7}{"won":>8}{"average":>9}{"avg win":>9}{"avg loss":>9}'
groups = ['SCAN', 'trend only (above 50 and 200 day)', 'ALL days (no filter)']
for name in EXITS:
    print(f'\n=== {name} ===\n{head}')
    for g in groups: line(g, res.get((g, name), []))
    for label, flag in (('NIFTY above its 200-day average', True), ('NIFTY below its 200-day average', False)):
        print(f' when {label}:')
        for g in ('SCAN', 'ALL days (no filter)'): line(g, [(d, r) for d, r in res.get((g, name), []) if up_market.get(d) is flag])
    print(' SCAN minus ALL, average per trade, by year:  ' + '  '.join(
        f'{y} {st.mean(a) - st.mean(b):+.2f}%' for y in sorted({d[:4] for d in dates})
        if (a := [r for d, r in res.get(('SCAN', name), []) if d[:4] == y]) and (b := [r for d, r in res.get(('ALL days (no filter)', name), []) if d[:4] == y])))

today = max(x[-1][0] for x in data.values()); picks = []
for sym, x in data.items():
    c = [r[4] for r in x]; v = [r[5] for r in x]; d = len(x) - 1
    if x[d][0] != today or sum(c[k] * v[k] for k in range(d - 20, d)) / 20 < 1e7: continue
    avgv = sum(v[d - 20:d]) / 20
    if c[d] > sum(c[d - 49:]) / 50 and c[d] > sum(c[d - 199:]) / 200 and c[d] / c[d - 5] > 1.03 and c[d] / c[d - 1] > 1.02 and v[d] > 1.5 * avgv:
        picks.append((v[d] / avgv, sym[:-3], x[d][2], c[d]))
print(f'\nShares passing the scan at the close of {today}: {len(picks)}')
for m, s, h, cl in sorted(picks, reverse=True)[:15]: print(f'  {s:14} buy above {h:9.2f}   close {cl:9.2f}   volume {m:.1f}x')
