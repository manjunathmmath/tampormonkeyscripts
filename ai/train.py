"""Train and judge a model on the recorder's files, only on days it has not seen (walk-forward).

    python train.py --target up60 data/ai/*.jsonl

Targets: up30 / up60 / upEOD (did the index go up over that time, flat moves left out) and plan_win (did the plan's first target come before its stop).
The model is shown only if it beats the baselines on the later days. Rules of thumb: fewer than about 60 days of rows = hints only.
"""
import argparse
import json
import os
from pathlib import Path

os.environ.setdefault("LOKY_MAX_CPU_COUNT", "4")

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.impute import SimpleImputer

from features import add_labels, build, matrix, read_rows


def models():
    return {
        "logistic": make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), LogisticRegression(C=0.05, max_iter=500)),
        "boosting": HistGradientBoostingClassifier(max_depth=3, learning_rate=0.05, max_iter=150, l2_regularization=5.0, min_samples_leaf=40),
    }


def score(y, p):
    p = np.clip(p, 0.01, 0.99)
    return {"n": int(len(y)), "accuracy": float(((p > 0.5) == (y == 1)).mean()), "logloss": float(log_loss(y, p)), "brier": float(brier_score_loss(y, p))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--target", default="up60", choices=["up30", "up60", "upEOD", "plan_win"])
    ap.add_argument("--min-train-days", type=int, default=20)
    ap.add_argument("--out", default="models")
    a = ap.parse_args()

    df = add_labels(build(read_rows(a.files)))
    df = df[df[a.target].notna()].reset_index(drop=True)
    days = sorted(df["day"].unique())
    print(f"{len(df)} rows, {len(days)} days, target {a.target}")
    if len(days) <= a.min_train_days:
        raise SystemExit(f"Only {len(days)} days: need more than {a.min_train_days} to test on later days. Keep recording.")
    X = matrix(df)
    y = df[a.target].to_numpy()
    cons = np.sign(df["consensus.net"].fillna(0).to_numpy())  # the app's own consensus as a baseline
    res = {k: ([], []) for k in [*models(), "consensus", "always_up"]}
    truth = []
    for d in days[a.min_train_days :]:
        tr, te = (df["day"] < d).to_numpy(), (df["day"] == d).to_numpy()
        if te.sum() == 0 or len(set(y[tr])) < 2:
            continue
        truth.append(y[te])
        for name, m in models().items():
            m.fit(X[tr], y[tr])
            res[name][0].append(m.predict_proba(X[te])[:, 1])
        res["consensus"][0].append(np.where(cons[te] > 0, 0.6, np.where(cons[te] < 0, 0.4, 0.5)))
        res["always_up"][0].append(np.full(te.sum(), y[tr].mean()))
    t = np.concatenate(truth)
    print("\nwalk-forward result on days after the first", a.min_train_days)
    out = {}
    for name, (ps, _) in res.items():
        out[name] = score(t, np.concatenate(ps))
        print(f"{name:10s} n={out[name]['n']:6d} accuracy={out[name]['accuracy']:.3f} logloss={out[name]['logloss']:.3f} brier={out[name]['brier']:.3f}")
    best = min(models(), key=lambda k: out[k]["logloss"])
    # a gain smaller than 0.01 in log loss is noise, not an edge
    beats = out[best]["logloss"] < min(out["consensus"]["logloss"], out["always_up"]["logloss"]) - 0.01
    print(f"\nbest model: {best}; beats the baselines on log loss: {beats}")
    final = models()[best].fit(X, y)
    Path(a.out).mkdir(exist_ok=True)
    joblib.dump({"model": final, "columns": list(X.columns), "target": a.target, "days": len(days), "result": out, "beats_baselines": bool(beats)}, f"{a.out}/{a.target}.joblib")
    Path(f"{a.out}/{a.target}.json").write_text(json.dumps({"target": a.target, "days": len(days), "result": out, "best": best, "beats_baselines": bool(beats)}, indent=2))
    print(f"saved {a.out}/{a.target}.joblib")


if __name__ == "__main__":
    main()
