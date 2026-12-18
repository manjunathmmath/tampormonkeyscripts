"""Turns the recorder's JSONL files (data/ai/*.jsonl, downloaded from the Recorder page) into a table a model can learn from.

One row per index per 5-minute slot. Features are everything the app knew at that slot (numbers and a few words turned into 0/1 columns), plus the market row of
the same slot and the other two indices' main readings. Labels come only from the LATER slots of the same day. Nothing here looks ahead of the row it describes.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

INDICES = ["NIFTY 50", "NIFTY BANK", "SENSEX"]
SHORT = {"NIFTY 50": "nf", "NIFTY BANK": "bn", "SENSEX": "sx"}
# words that become 0/1 columns (the rest of the words are ignored)
WORDS = ["score.zone", "futures.remark", "consensus.outcome", "finalVerdict.call", "finalVerdict.conf", "m.combo.strat.outcome", "m.market.signal.signal", "m.combo.comboKey"]
DROP = {"v", "at", "app", "errors", "day", "t", "kind", "name"}
PRICE = "score.trend.ltp"


def flat(o, prefix="", out=None, depth=0):
    out = {} if out is None else out
    if o is None:
        return out
    if isinstance(o, (bool, int, float, str)):
        out[prefix] = o
    elif isinstance(o, list):
        if len(o) <= 8 and all(not isinstance(x, (dict, list)) for x in o):
            out[prefix] = "|".join(map(str, o))
    elif isinstance(o, dict) and depth <= 5:
        for k, v in o.items():
            flat(v, f"{prefix}.{k}" if prefix else k, out, depth + 1)
    return out


def read_rows(paths):
    rows = []
    for p in paths:
        for line in Path(p).read_text(encoding="utf-8").splitlines():
            if line.strip():
                try:
                    rows.append(flat(json.loads(line)))
                except json.JSONDecodeError:
                    pass
    return pd.DataFrame(rows)


def minutes(t):
    return int(t[:2]) * 60 + int(t[3:5])


def build(df):
    """one feature row per index per slot, with the market row and the other indices joined on"""
    idx = df[df["kind"] == "index"].dropna(axis=1, how="all").copy()
    mkt = df[df["kind"] == "market"].dropna(axis=1, how="all").drop(columns=["kind", "name"]).add_prefix("m.")
    mkt = mkt.rename(columns={"m.day": "day", "m.t": "t"})
    out = idx.merge(mkt, on=["day", "t"], how="left")
    # the other indices' main readings at the same slot (the combination)
    for name, tag in SHORT.items():
        sub = idx[idx["name"] == name][["day", "t", "consensus.net", "score.parts.total", "finalVerdict.dir", PRICE]]
        sub.columns = ["day", "t"] + [f"{tag}.{c}" for c in sub.columns[2:]]
        out = out.merge(sub, on=["day", "t"], how="left")
    out["min_since_open"] = out["t"].map(minutes) - (9 * 60 + 15)
    out["weekday"] = pd.to_datetime(out["day"]).dt.weekday
    out["idx_code"] = out["name"].map({n: i for i, n in enumerate(INDICES)})
    return out.sort_values(["name", "day", "t"]).reset_index(drop=True)


def add_labels(df, band=0.001, slots30=6, slots60=12):
    """forward move from this slot's price over the next 30 min, 60 min and to the close, and whether a plan's first target or its stop came first"""
    df = df.copy()
    for col in ["ret30", "ret60", "retEOD", "plan_win"]:
        df[col] = np.nan
    for _, g in df.groupby(["name", "day"]):
        px = g[PRICE].to_numpy(dtype=float)
        n = len(g)
        i = g.index.to_numpy()
        for k, col in ((slots30, "ret30"), (slots60, "ret60")):
            fwd = np.full(n, np.nan)
            fwd[: n - k] = px[k:] / px[: n - k] - 1
            df.loc[i, col] = fwd
        df.loc[i, "retEOD"] = px[-1] / px - 1
        long = g.get("plan.plan.long")
        entry, stop, t1 = g.get("plan.plan.entryPx"), g.get("plan.plan.stop"), g.get("plan.plan.t1.price")
        if long is not None and stop is not None and t1 is not None:
            for j in range(n):
                if pd.isna(stop.iloc[j]) or pd.isna(t1.iloc[j]) or pd.isna(long.iloc[j]):
                    continue
                up = bool(long.iloc[j])
                for fut in px[j + 1 :]:
                    hit_t, hit_s = (fut >= t1.iloc[j], fut <= stop.iloc[j]) if up else (fut <= t1.iloc[j], fut >= stop.iloc[j])
                    if hit_t or hit_s:
                        df.loc[i[j], "plan_win"] = 1.0 if hit_t and not hit_s else 0.0
                        break
    df["up30"] = np.where(df["ret30"].abs() > band, (df["ret30"] > 0).astype(float), np.nan)
    df["up60"] = np.where(df["ret60"].abs() > band, (df["ret60"] > 0).astype(float), np.nan)
    df["upEOD"] = np.where(df["retEOD"].abs() > band, (df["retEOD"] > 0).astype(float), np.nan)
    return df


def matrix(df, columns=None):
    """numeric feature matrix; words in WORDS become 0/1 columns. With `columns` (from a saved model) the layout is forced to match."""
    X = df.drop(columns=[c for c in df.columns if c in DROP or c.startswith(("ret", "up", "plan_win"))], errors="ignore")
    words = [w for w in WORDS if w in X.columns]
    dummies = pd.get_dummies(X[words].astype(str), prefix=words, prefix_sep="=") if words else pd.DataFrame(index=X.index)
    num = X.drop(columns=words).select_dtypes(include=["number", "bool"]).astype(float)
    M = pd.concat([num, dummies.astype(float)], axis=1)
    return M.reindex(columns=columns, fill_value=0.0) if columns is not None else M


if __name__ == "__main__":
    files = sys.argv[1:]
    if not files:
        sys.exit("usage: python features.py data/ai/2026-12-10.jsonl [...]")
    d = add_labels(build(read_rows(files)))
    print(d.shape)
    print(d[["day", "t", "name", PRICE, "ret60", "up60", "plan_win"]].tail(10).to_string())
