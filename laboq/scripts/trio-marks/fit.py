"""Fit mark-only unordered outcomes, choose structure on 2025 Q4, and freeze."""
import gzip
import json
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
from scipy.special import logsumexp

samples_file, destination = map(Path, sys.argv[1:])
fit_end = "2025-09-30"
selection_end = "2025-12-31"
ridge = 12.0


def arrays(rows, columns):
    width = max(len(row["rows"]) for row in rows)
    x = np.zeros((len(rows), width, columns))
    mask = np.zeros((len(rows), width), dtype=bool)
    target = np.zeros(len(rows), dtype=np.int64)
    for i, race in enumerate(rows):
        target[i] = next(j for j, row in enumerate(race["rows"]) if row[0] == race["win"])
        for j, row in enumerate(race["rows"]):
            x[i, j, :] = row[3][:columns]
            mask[i, j] = True
    return x, mask, target


def likelihood(weights, data, penalty=0.0, gradient=False):
    x, mask, target = data
    logits = np.where(mask, x @ weights, -np.inf)
    normalizer = logsumexp(logits, axis=1)
    rows = np.arange(len(x))
    loss = (normalizer - logits[rows, target]).sum() + penalty * weights @ weights / 2
    if not gradient:
        return loss / len(x)
    residual = np.exp(logits - normalizer[:, None])
    residual[rows, target] -= 1
    return loss, np.einsum("ij,ijk->k", residual, x) + penalty * weights


train, selection = [], []
with gzip.open(samples_file, "rt") as stream:
    for line in stream:
        row = json.loads(line)
        if row["date"] <= fit_end:
            train.append(row)
        elif row["date"] <= selection_end:
            selection.append(row)

models = {}
for name, features in (("additive", 27), ("cooccurrence", 46)):
    train_arrays = arrays(train, features)
    tune_arrays = arrays(selection, features)
    fit = minimize(likelihood, np.zeros(features), args=(train_arrays, ridge, True),
                   method="L-BFGS-B", jac=True, options={"ftol": 1e-11, "gtol": 1e-6})
    if not fit.success or not np.isfinite(fit.x).all():
        raise RuntimeError(f"{name}: {fit.message}")
    models[name] = {"weights": fit.x.tolist(), "selectionLogLoss": likelihood(fit.x, tune_arrays)}

primary = min(models, key=lambda name: models[name]["selectionLogLoss"])
model = {"trainingEnd": fit_end, "selectionEnd": selection_end, "evaluationEnd": "2026-06-30",
         "trainingRaces": len(train), "selectionRaces": len(selection), "l2": ridge,
         "primary": primary, "models": models, "weights": models[primary]["weights"]}
destination.write_text(json.dumps(model, ensure_ascii=False, indent=2) + "\n")
print({name: info["selectionLogLoss"] for name, info in models.items()}, primary, len(train), len(selection))
