"""Did the recorded signals match what the index did next?  Usage: python signals_report.py <groot-all-days.jsonl>
Reads only. A slot's read is compared with the index price 30 and 60 minutes later and at the day's last slot."""
import collections, json, sys

sys.stdout.reconfigure(encoding='utf-8')
IDX = ['NIFTY 50', 'NIFTY BANK', 'SENSEX']
sign = lambda x: (x > 0) - (x < 0)
num = lambda x: float(x) if x not in (None, '') else 0.0
mins = lambda t: int(t[:2]) * 60 + int(t[3:5])

def reads(r):
    """every directional read in a slot: name -> +1 / -1 / 0"""
    out = {}
    def put(k, f):
        try: out[k] = sign(f())
        except (KeyError, TypeError, ValueError): pass
    c = r.get('consensus') or {}
    put('Consensus call', lambda: 1 if 'LONG' in c['outcome'] else -1 if 'SHORT' in c['outcome'] else 0)
    for f in c.get('families') or []:
        put(f"group: {f['name']}", lambda f=f: num(f['dir']))
    for k, v in ((r.get('score') or {}).get('parts') or {}).items():
        put(f'score: {k}', lambda v=v: num(v))
    put('Final verdict direction', lambda: num(r['finalVerdict']['dir']))
    put('Level probability lean', lambda: num(r['levelProb']['netDir']) if abs(num(r['levelProb']['netDir'])) >= 0.2 else 0)
    put('Live context view', lambda: num(r['liveContext']['live']))
    put('Trade plan side', lambda: num(r['plan']['dir']) if r['plan'].get('plan') else 0)
    return out

rows = collections.defaultdict(list)  # (name, day) -> [(minute, price, reads)]
for line in open(sys.argv[1], encoding='utf-8'):
    r = json.loads(line)
    if r.get('kind') != 'index' or r.get('name') not in IDX: continue
    try: px = float(r['score']['trend']['ltp'])
    except (KeyError, TypeError): continue
    rows[(r['name'], r['day'])].append((mins(r['t']), px, reads(r)))
for v in rows.values(): v.sort(key=lambda x: x[0])
days = sorted({d for _, d in rows})

print(f'{len(days)} days: {", ".join(days)}\n')
print('What the index did (first slot -> last slot):')
for n in IDX:
    print(f'  {n:11}', '  '.join(f'{d[5:]} {100 * (rows[(n, d)][-1][1] / rows[(n, d)][0][1] - 1):+.2f}%' for d in days if rows.get((n, d))))

def measure(horizon):
    """signal -> day -> list of (read, move in % over the horizon), all indices pooled"""
    res = collections.defaultdict(lambda: collections.defaultdict(list))
    for (n, d), v in rows.items():
        at = {m: p for m, p, _ in v}
        for m, p, rd in v:
            later = v[-1][1] if horizon is None else at.get(m + horizon)
            if later is None or (horizon is None and m >= v[-1][0] - 30): continue
            for k, s in rd.items(): res[k][d].append((s, 100 * (later / p - 1)))
    return res

for title, h in (('30 MINUTES LATER', 30), ('60 MINUTES LATER', 60), ("AT THE DAY'S END", None)):
    res = measure(h)
    print(f'\n=== {title} (all three indices) ===')
    print('said = share of slots with a direction. right = price went that way. avg = % gained per read going that way.')
    print("skill = avg minus what the same up/down mix would have got on that day's average move (0 = no better than the day itself).")
    print(f'{"signal":30}{"said":>6}{"right":>7}{"avg%":>8}{"skill%":>8}{"days skill>0":>14}   by day (skill%)')
    table = []
    for k, per in res.items():
        total = sum(len(x) for x in per.values()); used = []; sk = {}
        for d, x in per.items():
            act = [(s, mv) for s, mv in x if s]
            used += act
            if not act: continue
            drift = sum(mv for _, mv in x) / len(x)
            sk[d] = (sum(s * (mv - drift) for s, mv in act), len(act))
        if len(used) < 20: continue
        right = 100 * sum(1 for s, mv in used if s * mv > 0) / len(used)
        avg = sum(s * mv for s, mv in used) / len(used)
        skill = sum(a for a, _ in sk.values()) / len(used)
        table.append((skill, k, 100 * len(used) / total, right, avg, sum(1 for a, _ in sk.values() if a > 0), sk))
    for skill, k, said, right, avg, good, sk in sorted(table, key=lambda t: -t[0]):
        by = '  '.join(f'{sk[d][0] / sk[d][1]:+.3f}' if d in sk else '   -  ' for d in days)
        print(f'{k[:30]:30}{said:5.0f}%{right:6.0f}%{avg:+8.3f}{skill:+8.3f}{f"{good} of {len(sk)}":>14}   {by}')

print('\n=== THE MORNING READ against the rest of the day (one case per index per day) ===')
print('Each cell: right / cases that had a direction. Move measured from that time to the last slot.')
keys = ['Consensus call', 'Final verdict direction', 'Trade plan side', 'group: futures', 'group: options', 'group: trend', 'score: nine_fifteen', 'Live context view', 'score: total']
times = [('09:30', 570), ('10:00', 600), ('11:00', 660), ('13:00', 780)]
print(f'{"signal":26}' + ''.join(f'{t:>9}' for t, _ in times))
for k in keys:
    cells = []
    for _, at in times:
        right = n = 0
        for v in rows.values():
            slot = next((x for x in v if x[0] >= at), None)
            if slot and slot[2].get(k):
                n += 1; right += slot[2][k] * (v[-1][1] - slot[1]) > 0
        cells.append(f'{right}/{n}' if n else '-')
    print(f'{k:26}' + ''.join(f'{c:>9}' for c in cells))
