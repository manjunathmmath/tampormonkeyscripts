"""Do price signals known at 9:20 say which way NIFTY / BANK NIFTY goes to the close?  Uses data/research/touch_study.json.
Rules are searched on the first 60% of days only and then checked on the last 40%, which the search never saw."""
import itertools, json, os, random, sys
sys.stdout.reconfigure(encoding='utf-8')
data = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'research', 'touch_study.json')))

def features(r):
    p = r['pos']; z = r['z']; gap = 100 * (r['o'] / r['pc'] - 1); first = 100 * (r['c9'] / r['o'] - 1)
    return {
        '9:15 zone': 'up' if z in ('ASO', 'AST') else 'down' if z in ('BSO', 'BST') else 'inside',
        'first candle': 'up' if first > 0 else 'down',
        'gap': 'up' if gap > 0.3 else 'down' if gap < -0.3 else 'flat',
        '200-day average': 'above' if p['p200'] > 0 else 'below',
        '20-day trend': 'up' if p['r20'] > 0 else 'down',
        '5-day trend': 'up' if p['r5'] > 0 else 'down',
        'VIX': 'high' if r['v'] >= 15 else 'low',
    }

def stat(days):
    n = len(days)
    if not n: return 0, 0.0, 0.0
    return n, 100 * sum(u for u, _ in days) / n, sum(m for _, m in days) / n

sets = {}
for name, s in data['studies'].items():
    rows = [(features(r), (r['c'] > r['c9'], 100 * (r['c'] / r['c9'] - 1)), r['d']) for r in s['rows'] if r.get('c9') and r.get('pc') and r.get('pos') and r['pos'].get('p200') is not None]
    cut = int(len(rows) * 0.6)
    sets[name] = (rows[:cut], rows[cut:])
keys = list(next(iter(sets.values()))[0][0][0])
values = {k: sorted({f[k] for tr, te in sets.values() for f, _, _ in tr + te}) for k in keys}
rules = [tuple(zip(ks, vs)) for n in (1, 2, 3) for ks in itertools.combinations(keys, n) for vs in itertools.product(*[values[k] for k in ks])]
match = lambda rows, rule: [o for f, o, _ in rows if all(f[k] == v for k, v in rule)]

def search(train, test):
    """rules that leaned at least 8 points from the average day in training (40+ days), with what they then did in the test"""
    base_tr, base_te = stat([o for _, o, _ in train])[1], stat([o for _, o, _ in test])[1]
    found = []
    for rule in rules:
        n, up, _ = stat(match(train, rule))
        if n < 40 or abs(up - base_tr) < 8: continue
        side = 1 if up > base_tr else -1
        m, up2, mv2 = stat(match(test, rule))
        if m < 15: continue
        found.append((rule, side, n, up, m, up2, mv2, side * (up2 - base_te)))
    return base_tr, base_te, found

random.seed(1)
for name, (train, test) in sets.items():
    base_tr, base_te, found = search(train, test)
    print(f'\n=== {name}: {len(train)} days to search ({train[0][2]} to {train[-1][2]}), {len(test)} unseen days ({test[0][2]} to {test[-1][2]}) ===')
    print(f'Average day, closed above the 9:20 price: {base_tr:.0f}% in search, {base_te:.0f}% in unseen.')
    held = [x for x in found if x[7] >= 5]
    print(f'{len(rules)} rules tried, {len(found)} looked promising in search, {len(held)} of them still leaned the same way (5+ points) on unseen days.')
    # the same search with the outcomes shuffled: what pure luck produces
    luck = []
    for _ in range(40):
        outs = [o for _, o, _ in train + test]; random.shuffle(outs)
        mixed = [(f, o, d) for (f, _, d), o in zip(train + test, outs)]
        _, _, fl = search(mixed[:len(train)], mixed[len(train):])
        if fl: luck.append(100 * sum(1 for x in fl if x[7] >= 5) / len(fl))
    real = 100 * len(held) / len(found) if found else 0
    print(f'Held up: {real:.0f}% of the promising rules. With random outcomes: {sum(luck) / len(luck):.0f}% on average ({sum(1 for x in luck if x >= real)} of {len(luck)} random runs did as well or better).')
    print('Strongest rules from search, and how they did unseen (up% = closed above the 9:20 price):')
    for rule, side, n, up, m, up2, mv2, edge in sorted(found, key=lambda x: -abs(x[3] - base_tr))[:8]:
        print(f'  {" + ".join(f"{k}={v}" for k, v in rule):62} expect {"UP  " if side > 0 else "DOWN"} search {up:3.0f}% of {n:3}   unseen {up2:3.0f}% of {m:3}  avg {mv2:+.2f}%')
    print('All signals lined up (fixed in advance):')
    for label, v, gap, c in (('all up', 'up', 'above', 'up'), ('all down', 'down', 'below', 'down')):
        rule = (('9:15 zone', v), ('first candle', v), ('200-day average', gap), ('20-day trend', c))
        for part, rows in (('search', train), ('unseen', test)):
            n, up, mv = stat(match(rows, rule))
            print(f'  {label:8} {part}: closed up {up:.0f}% of {n} days, average {mv:+.2f}%')
