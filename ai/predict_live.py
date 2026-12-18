"""Read the newest recorded slot from your server and print the model's probability for each index.

    set GROOT_URL=https://bdj.gsy.mybluehost.me   (no trailing slash)
    set GROOT_SECRET=<your app secret>
    python predict_live.py --model models/up60.joblib [--loop]

The model gives a probability, never an order. Run it on your laptop while the market is open; the server only has to be recording.
"""
import argparse
import datetime
import os
import time
import urllib.request

os.environ.setdefault("LOKY_MAX_CPU_COUNT", "4")
import joblib
import pandas as pd

from features import PRICE, build, flat, matrix


def fetch(path):
    req = urllib.request.Request(os.environ["GROOT_URL"].rstrip("/") + path, headers={"Authorization": "Bearer " + os.environ["GROOT_SECRET"]})
    with urllib.request.urlopen(req, timeout=30) as r:
        import json

        return json.loads(r.read())


def once(bundle):
    today = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=5, minutes=30)).strftime("%Y-%m-%d")
    rows = fetch(f"/recorder/latest?day={today}")["rows"]
    if not rows:
        print("no recorded slot yet today")
        return
    df = build(pd.DataFrame([flat(r) for r in rows]))
    p = bundle["model"].predict_proba(matrix(df, bundle["columns"]))[:, 1]
    print(f"slot {df['t'].iloc[0]}  model {bundle['target']} ({bundle['days']} days, beats baselines: {bundle['beats_baselines']})")
    what = "chance the plan wins" if bundle["target"] == "plan_win" else "chance of up"
    for (_, r), prob in zip(df.iterrows(), p):
        print(f"  {r['name']:11s} price {r[PRICE]:>10.2f}   {what}: {prob:5.1%}   app consensus: {r.get('consensus.outcome', '')}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--loop", action="store_true")
    a = ap.parse_args()
    b = joblib.load(a.model)
    once(b)
    while a.loop:
        time.sleep(60)
        once(b)
