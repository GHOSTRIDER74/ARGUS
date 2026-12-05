# ARGUS: Digital Twin and Hybrid Drift Analytics for Semiconductor Telemetry

ARGUS replays the public UCI **SECOM** dataset as a telemetry stream into a software digital twin of a six-workcell fab line. It runs two drift detectors side by side (an adaptive **CUSUM** and an **LSTM autoencoder**), ranks the channels behind an alert with **Kernel SHAP**, and turns drift severity into scrap, downtime, electricity cost and Scope 2 CO2e estimates. Results are shown on a React dashboard.

> Final-year project, Department of AI & DS, B.M.S. College of Engineering, Bengaluru.
> Paper: *ARGUS: A Digital Twin and Hybrid Drift Analytics Framework for Semiconductor Manufacturing Telemetry* (Shruthi K. R., Akarsh Naik, Amogh Manjunath, Manoj Kumar N.).
> Full requirements: [SRS.md](SRS.md).

---

## Read this first: how SECOM is mapped to process steps

**It isn't. We assigned it.**

SECOM [1] is anonymised. The UCI page gives the number of features, the pass/fail labels and time stamps. It gives **no sensor names and no process step or tool for any column**, and we know of no public source that does. So the process-step structure in ARGUS is imposed on the data, not recovered from it. Public fab datasets such as SECOM are released without sensor semantics, so the surrogate labels are an explicit modelling choice.

The rule is fixed and the code is in [`EDA/preprocessing.py`](EDA/preprocessing.py):

1. Parse the time stamps. Rows are already in time order (19 July to 17 October 2008), so the original order is kept.
2. Drop features where fewer than 50% of values are observed (28 features).
3. Drop features with one distinct value or fewer (116 features). The two filters don't overlap, so 590 − 28 − 116 = **446** features remain.
4. Take the **first 20** of the 446, in ascending SECOM column order.
5. Name them in blocks of four: etch, deposition, CMP, lithography, wet clean.

Only 20 of 446 features are used by the twin. That is a modelling choice (four channels for each of five station types). It does not mean the other 426 are uninformative.

Only 20 of the 446 retained features are used by the twin. This is a modelling choice, not a claim that the other features are uninformative.

**The labels are names for software channels. They carry no physical meaning.** Several channels have values that couldn't be real for the quantity they are named after (for example `pad_pressure` and `slurry_flow` are centred on zero, `particle_count` is entirely negative), and the four etch channels are almost uncorrelated, which a real etcher would not be. Detection results depend only on the numbers in SECOM features 1–4. Anything that depends on what a channel *means* (the energy, carbon and cost numbers, the SHAP "root cause") is an illustration of the calculation, not a measurement.

The full table is below and is also shipped as [`secom_surrogate_channel_map.csv`](secom_surrogate_channel_map.csv). Feature index is the 1-based column number in `secom.data`. Statistics are on raw values before imputation.

| Channel | SECOM feature | Surrogate label | Workcell | Mean | Std |
|---|---:|---|---|---:|---:|
| C1 | 1 | rf_power | ETCH-01/02 | 3014.45 | 73.62 |
| C2 | 2 | etch_rate | ETCH-01/02 | 2495.85 | 80.41 |
| C3 | 3 | chamber_pressure | ETCH-01/02 | 2200.55 | 29.51 |
| C4 | 4 | etchant_gas_flow | ETCH-01/02 | 1396.38 | 441.69 |
| C5 | 5 | dep_temp | DEP-01 | 4.20 | 56.36 |
| C6 | 7 | gas_flow_rate | DEP-01 | 101.11 | 6.24 |
| C7 | 8 | film_thickness | DEP-01 | 0.12 | 0.01 |
| C8 | 9 | chamber_vacuum | DEP-01 | 1.46 | 0.07 |
| C9 | 10 | pad_pressure | CMP-01 | −0.0008 | 0.015 |
| C10 | 11 | slurry_flow | CMP-01 | 0.0001 | 0.009 |
| C11 | 12 | rotation_speed | CMP-01 | 0.96 | 0.01 |
| C12 | 13 | friction_coefficient | CMP-01 | 199.96 | 3.26 |
| C13 | 15 | focus_offset | LITHO-01 | 9.01 | 2.80 |
| C14 | 16 | exposure_dose | LITHO-01 | 413.09 | 17.22 |
| C15 | 17 | alignment_error | LITHO-01 | 9.91 | 2.40 |
| C16 | 18 | lens_temp | LITHO-01 | 0.97 | 0.01 |
| C17 | 19 | bath_temp | CLEAN-01 | 190.05 | 2.78 |
| C18 | 20 | chemical_ph | CLEAN-01 | 12.48 | 0.22 |
| C19 | 21 | rinse_flow | CLEAN-01 | 1.41 | 0.02 |
| C20 | 22 | particle_count | CLEAN-01 | −5618.39 | 626.82 |

Features 6 and 14 are missing from the list because they don't pass the filters in steps 2–3.

To rebuild the table from the raw file and check it yourself:

```bash
python scripts/prepare_data.py          # downloads SECOM into data/raw/ and runs EDA/preprocessing.py
# EDA/preprocessing.py rewrites secom_surrogate_channel_map.csv and data/processed/secom_processed.csv
```

The twin's routing is also synthetic. SECOM has no tool IDs, so each record goes to ETCH-01 or ETCH-02 by its index modulo 2.

---

## How it works

```
SECOM files (1,567 runs) ─► 1.ingestion ─► 2.twin ─────────► 7.api (FastAPI :8000) ─► 8.dashboard (React :5173)
                            replay         6 workcells        REST routes              operator pages
                                           + hybrid detection
                                           (3.drift: CUSUM + LSTM-AE)
                                           4.impact (cost) · 5.lca (kWh, CO2e) · 6.simulation (what-if)
```

- **CUSUM:** absolute-deviation CUSUM per channel, k = 1.2, decay 0.75 in control and 0.95 out of control, limit h = 15.
- **LSTM autoencoder:** 30-record windows over the four etch channels (C1–C4), hidden size 32, alarm when reconstruction error is above τ99, the 99th percentile on held-out baseline windows.
- **Fusion in the benchmark:** logical OR of the two (Tables 5–6).
- **Health rule in the live twin:** WARNING when CUSUM > 8, any |z| > 2, or LSTM error > τ99; CRITICAL when CUSUM > 15, ≥ 3 violations, or both engines alarm together (CUSUM-confirmed escalation). Each event records which engine fired. The live autoencoder runs on the etch tools and has τ99 = 1.02.
- **Root cause:** online, the channel with the highest CUSUM statistic (or the largest reconstruction error for an autoencoder-only alarm). Offline, a gradient-boosting surrogate plus Kernel SHAP on window means.
- **Cost and carbon:** all constants (scrap cost, downtime cost, tariff, 0.42 kg CO2e/kWh, the RF-power energy proxy) are assumptions stated in the paper. Replace them with site data before reading anything into the totals.

## Reproducing the paper's benchmark

The benchmark behind Tables 5 and 6 of the paper is [`src/3.drift/real_benchmark.py`](src/3.drift/real_benchmark.py).

```bash
python scripts/prepare_data.py
python src/3.drift/real_benchmark.py --seeds 3 --epochs 20
# writes results/real_benchmark_results.json
```

Setup as in the paper:

- Channels C1–C4 (SECOM features 1–4), re-standardised with the mean and std of records 0–499.
- LSTM-AE trained on windows ending before record 400. τ99 set on windows ending at records 400–499. Evaluation covers every window ending at record 500 or later.
- Three drift types (gradual ramp +0.04σ per record, sudden step +3σ, cyclical ±1.5σ with period 50) injected into each of the four channels at onsets 800, 1000 and 1200: 36 scenarios, times 3 training seeds, 108 runs.
- Detectors: EWMA (λ = 0.2, L = 3), CUSUM, LSTM-AE, and CUSUM OR LSTM-AE.
- Metrics: F1 over evaluation windows, false alarm rate on pre-onset windows, and latency in windows.

What the paper reports (your numbers may differ slightly with torch version and hardware):

| Method | Latency (windows) | FAR (%) | F1 |
|---|---:|---:|---:|
| EWMA | 3.3 | 35.1 | 0.75 |
| CUSUM | 158.6 | 0.0 | 0.66 |
| LSTM-AE | 3.5 | 31.0 | 0.80 |
| ARGUS (OR fusion) | 3.5 | 31.0 | 0.80 |

CUSUM is strong on sudden steps (F1 0.99) and gradual ramps (0.93) with no false alarms, but misses zero-mean oscillations (F1 0.05). The autoencoder catches oscillations (F1 0.71) but raises false alarms because SECOM drifts on its own after the baseline period. **OR fusion gives exactly the autoencoder's numbers**, so in its current form it does not beat either engine alone. This is stated as a negative result in the paper.

`scripts/eval_live_twin.py` is a different test: it replays the same 36 injections through the live twin and compares CUSUM alone against the twin's WARNING/CRITICAL rule. Its numbers are not the paper's Table 5:

| Live twin (36 runs) | CUSUM only | Graded hybrid |
|---|---:|---:|
| Alert F1 / FAR | 0.717 / 18.8% | 0.792 / 34.8% |
| Critical F1 / FAR | 0.579 / 0.0% | 0.736 / 6.1% |
| Critical drifts detected | 86.1% | 100% |
| Mean latency to critical (records) | 93.0 | 8.9 |

## Setup

Python 3.10+ and Node.js 20+.

```bash
git clone https://github.com/GHOSTRIDER74/ARGUS.git
cd ARGUS
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt

python scripts/prepare_data.py    # downloads SECOM, builds data/processed/secom_processed.csv

cd src/8.dashboard
npm install
cd ../..
```

## Run

Two terminals from the project root.

```bash
# Terminal 1: API on http://localhost:8000 (docs at /docs)
python src/7.api/main.py
```

```bash
# Terminal 2: dashboard on http://localhost:5173
cd src/8.dashboard
npm run dev
```

Open http://localhost:5173 and go to **Digital Twin**. On first start the API trains the live LSTM autoencoder (a few seconds) and saves it to `trained_models/live_lstm/`.

Other commands:

```bash
python src/3.drift/pipeline.py    # offline demo: CUSUM + LSTM-AE + SHAP plot
pytest tests -v                   # unit tests
```

## Repository layout

```
EDA/preprocessing.py       SECOM preprocessing and the surrogate channel assignment
secom_surrogate_channel_map.csv   the channel table above, machine-readable
scripts/                   data download, live-twin evaluation, Fig. 3
src/1.ingestion/           record streamer
src/2.twin/                digital twin state manager
src/3.drift/               CUSUM, LSTM-AE, SHAP, benchmark, offline pipeline
src/4.impact/ 5.lca/ 6.simulation/
src/7.api/                 FastAPI backend
src/8.dashboard/           React + Vite dashboard
tests/                     unit tests
```

`data/`, `results/` and `trained_models/` are generated locally and are not committed.

## Limitations

- The feature-to-process-step mapping is ours (see the top of this file). Findings about specific physical faults, root causes or energy use need a dataset with documented sensors.
- The autoencoder and its threshold are frozen after records 0–499, while SECOM keeps drifting. That causes the 31% false alarm rate. Retraining or adaptive thresholds are future work.
- Imputation medians and winsorisation percentiles are computed over all 1,567 records, so a little information from the evaluation period enters preprocessing.
- ARGUS was tested by replaying SECOM with synthetic drift injected, not on live tool data, and it is advisory only.

## Reference

[1] M. McCann and A. Johnston (2008). SECOM. UCI Machine Learning Repository. https://doi.org/10.24432/C54305

## License

MIT
