"""Standalone raw-Shin wide picks using the frozen consensus arithmetic."""

from collections import Counter

import numpy as np

from market_formulas import base_probs, cap, geometry, project
from wide_consensus_inference import THRESHOLD, shin_book


def score(row):
    phase = row.get("price_phase")
    if phase not in ("preclose", "final") or "labels" in row:
        raise ValueError("invalid inference input")

    keys, maps = geometry(len(row["features"]["entries"]))
    _, odds = base_probs(row, keys)
    diagnostics = Counter()
    joint = shin_book(odds["3rentan"], diagnostics)
    probabilities = cap(project(joint, "wide", keys, maps), "wide") * 3
    if (not np.isfinite(probabilities).all() or np.any(probabilities > 1 + 1e-6)
            or not np.isclose(probabilities.sum(), 3, atol=1e-6)):
        raise ValueError("invalid Shin probability")

    wide_odds = odds["wide"]
    expected = probabilities * wide_odds[:, 0]
    tickets = [
        {
            "selection": "-".join(map(str, pair)),
            "odds_min": float(wide_odds[index, 0]),
            "odds_max": float(wide_odds[index, 1]),
            "shin_probability": float(probabilities[index]),
            "shin_expected_return_proxy": float(expected[index]),
        }
        for index, pair in enumerate(keys["wide"])
        if expected[index] >= THRESHOLD
    ]
    return {
        "id": "shin_wide",
        "market": "wide",
        "price_phase": phase,
        "threshold": THRESHOLD,
        "tickets": tickets,
        "diagnostics": dict(diagnostics),
    }
