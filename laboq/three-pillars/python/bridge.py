"""Server entry point for frozen inference and canonical historical replay."""

import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import warnings
from itertools import groupby

PINNED_DATA = {
    "keirin_data.py": "5c913667c1d15e5d63d75e17b7884472344e3be6",
    "dataset/manifest.json": "dfddd31e36d7d501d53d8a9d407885d4e37a5654",
    "vault_public_cert.pem": "8cd4c9e4c9a53ca5776e4c25d985100aa0c7360b",
}
INPUT_KEYS = ("race_id", "features", "final_odds", "price_phase")
ARCHIVE_VERSION = "three-pillars-wide-consensus-v2"
INFERENCE_ERRORS = (ValueError, KeyError, ArithmeticError, RuntimeWarning, TypeError)


def canonical_reader():
    folder = os.environ.get("LABOQ_KEIRIN_DATA_DIR")
    if not folder or not os.environ.get("KEIRIN_SEVEN_BET_PRIVATE_KEY_PEM"):
        raise RuntimeError("競輪統合データの認可済み復号環境が未設定です")
    root = Path(folder).resolve()
    for path, digest in PINNED_DATA.items():
        content = (root / path).read_bytes()
        prefix = f"blob {len(content)}\0".encode()
        if hashlib.sha1(prefix + content).hexdigest() != digest:
            raise RuntimeError("競輪統合データの固定版と一致しません")
    spec = importlib.util.spec_from_file_location("canonical_keirin_data", root / "keirin_data.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.iter_races


def safe_score(row):
    from three_pillars_inference import score as original_score
    from wide_consensus_inference import score

    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)
        try:
            existing = score(row)
        except INFERENCE_ERRORS:
            existing = {**original_score(row), "consensus_error": "一致ワイドの推論を完了できませんでした"}
        return with_shin_wide(row, existing)


def with_shin_wide(row, existing):
    from shin_wide_inference import score

    try:
        return {**existing, "shin_wide": score(row)}
    except INFERENCE_ERRORS:
        return {**existing, "shin_wide_error": "Shin単独の推論を完了できませんでした"}


def historical_records(start, end):
    reader = canonical_reader()
    for row in reader(start, end):
        features = row["features"]
        race = features["race"]
        entries = sorted(features["entries"], key=lambda e: e["car_no"])
        groups = {}
        for entry in entries:
            groups.setdefault(entry["line_id"], []).append(entry)
        line = [
            [e["car_no"] for e in sorted(group, key=lambda e: e["line_position"])]
            for group in groups.values()
        ]
        card = {
            "id": row["race_id"], "date": race["race_date"], "track": race["track"],
            "type": race["race_type"], "grade": race["meeting_grade"], "no": int(race["race_no"]),
            "entries": [
                {"car": e["car_no"], "name": e["player_name"], "pref": e["prefecture"],
                 "term": e["term"], "class": e["class"], "score": e["score"]}
                for e in entries
            ],
            "lines": line, "source": "競輪統合データ",
            "start": race["start_time"], "deadline": race["deadline"],
        }
        labels = row["labels"]
        payouts = labels["payout_yen"]
        out = {"card": card, "payouts": payouts}
        finish = labels.get("finish_order")
        names = {e["car_no"]: e["player_name"] for e in entries}
        if isinstance(finish, list) and len(finish) == len(names) and all(type(c) is int for c in finish) and set(finish) == set(names):
            out["finishes"] = [
                {"car": number, "rank": rank, "name": names[number]}
                for rank, number in enumerate(finish, 1)
            ]
        try:
            out["score"] = safe_score({k: row[k] for k in INPUT_KEYS})
        except (ValueError, KeyError, ArithmeticError, RuntimeWarning, TypeError):
            out["error"] = "固定モデルの入力契約または推論検証を満たしません"
        yield out


def historical_day(day):
    return list(historical_records(day, day))


def daily_totals(records):
    from three_pillars_inference import CONFIG
    from wide_consensus_inference import ID

    model_ids = [spec["id"] for spec in CONFIG["models"]] + [ID]

    days = {}
    for record in records:
        day = record["card"]["date"]
        if day not in days:
            days[day] = {
                model_id: dict(
                    id=model_id, scoredRaces=0, candidateRaces=0, settledRaces=0,
                    hitRaces=0, tickets=0, hits=0, settledStake=0, paid=0,
                    pendingStake=0, unavailable=0, unrecorded=0, pending=0, fetchFailures=0,
                )
                for model_id in model_ids
            }
        totals = days[day]
        if "score" not in record:
            for total in totals.values():
                total["unavailable"] += 1
            continue
        pillars = {pillar["id"]: pillar for pillar in record["score"]["pillars"]}
        for model_id, total in totals.items():
            pillar = pillars.get(model_id)
            if pillar is None:
                total["unavailable" if model_id == ID and record["score"].get("consensus_error") else "unrecorded"] += 1
                continue
            tickets = pillar["tickets"]
            payouts = record["payouts"][pillar["market"]]
            paid = [payouts.get(t["selection"], 0) for t in tickets]
            hits = sum(v > 0 for v in paid)
            total["scoredRaces"] += 1
            total["candidateRaces"] += bool(tickets)
            total["settledRaces"] += bool(tickets)
            total["hitRaces"] += bool(hits)
            total["tickets"] += len(tickets)
            total["hits"] += hits
            total["settledStake"] += 100 * len(tickets)
            total["paid"] += sum(paid)
    return [{"day": day, "totals": list(days[day].values())} for day in sorted(days)]


def export_archive(start, end, folder):
    destination = Path(folder)
    destination.mkdir(parents=True, exist_ok=True)
    for month, records in groupby(historical_records(start, end), key=lambda row: row["card"]["date"][:7]):
        rows = list(records)
        payload = {"version": ARCHIVE_VERSION, "month": month, "rows": rows, "totals": daily_totals(rows)}
        with gzip.open(destination / (month + ".json.gz"), "wt", encoding="utf-8") as stream:
            json.dump(payload, stream, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def main():
    action = sys.argv[1]
    if action == "export_archive":
        export_archive(*sys.argv[2:5])
        return
    if action in ("historical", "historical_range"):
        try:
            value = historical_day(sys.argv[2]) if action == "historical" else daily_totals(historical_records(*sys.argv[2:4]))
        except RuntimeError as exc:
            message = str(exc)
            if not message.startswith("競輪統合データ"):
                raise
            value = {"error": message}
    elif action == "consensus_replay":
        from wide_consensus_inference import append_consensus
        payload = json.load(sys.stdin)
        row = payload["input"]
        if set(row) != set(INPUT_KEYS):
            raise ValueError("invalid replay input")
        with warnings.catch_warnings():
            warnings.simplefilter("error", RuntimeWarning)
            existing = payload["score"]
            if not any(pillar["id"] == "wide_consensus" for pillar in existing["pillars"]):
                existing = append_consensus(row, existing)
            value = with_shin_wide(row, existing)
    elif action == "inference":
        row = json.load(sys.stdin)
        if set(row) != set(INPUT_KEYS) or row["price_phase"] not in ("preclose", "final"):
            raise ValueError("invalid inference request")
        try:
            value = safe_score(row)
        except (ValueError, KeyError, ArithmeticError, RuntimeWarning, TypeError):
            value = {"error": "固定モデルの入力契約または推論検証を満たしません"}
    else:
        raise ValueError("invalid action")
    print(json.dumps(value, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
