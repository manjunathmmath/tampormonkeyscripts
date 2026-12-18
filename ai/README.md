# Training a model on the recorded data

1. Download the days from the app's Recorder page (JSONL, one file per day) into `data/ai/` next to this folder.
2. `pip install pandas scikit-learn joblib numpy`
3. Look at the table: `python features.py data/ai/*.jsonl`
4. Train and test on later days only: `python train.py --target up60 data/ai/*.jsonl` (targets: up30, up60, upEOD, plan_win). It prints the model beside the baselines (the app's own consensus, "always up") and saves `models/<target>.joblib`.
5. Live: `python predict_live.py --model models/up60.joblib --loop` (needs GROOT_URL and GROOT_SECRET).

Need more than 20 days before step 4 runs (`--min-train-days`), and about 60 to 120 days before the result means much. If the model does not beat the baselines, that is the answer: keep using the rules.
