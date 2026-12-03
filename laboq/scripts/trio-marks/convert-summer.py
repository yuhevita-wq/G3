"""Convert the two pinned July/August K-Dreams batches into the replay format."""
import csv
import gzip
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

folder, payouts_file = map(Path, sys.argv[1:])
races = defaultdict(dict)
payouts = defaultdict(set)
for file in sorted(folder.glob('batch_*.csv.gz')):
    with gzip.open(file, 'rt', encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            if row['odds_status'] != 'available' or row['odds_phase'] != 'final':
                continue
            key = '-'.join(sorted(re.findall(r'[1-9]', row['combination'])))
            market = races[row['race_id']]
            odds = float(row['odds'])
            if market.get(key, odds) != odds:
                raise ValueError((row['race_id'], key))
            market[key] = odds

with payouts_file.open(encoding='utf-8-sig', newline='') as stream:
    for row in csv.DictReader(stream):
        if row['race_id'] not in races or row['bet_code'] != 'trio':
            continue
        payout = row['payout_yen']
        key = '-'.join(sorted(re.findall(r'[1-9]', row['combination'])))
        payouts[row['race_id']].add((key, int(payout)) if row['status'] == 'paid' and payout.isdigit() else (None, None))

with gzip.open(folder / 'odds_2026.jsonl.gz', 'wt', encoding='utf-8') as stream:
    for rid, market in sorted(races.items()):
        stream.write(json.dumps({'race_id': rid, 'odds': {'3連複': market}}, ensure_ascii=False) + '\n')

with gzip.open(folder / 'payouts.jsonl.gz', 'wt', encoding='utf-8') as stream:
    for rid, found in sorted(payouts.items()):
        if len(found) != 1:
            continue
        (key, amount), = found
        if key is not None:
            stream.write(json.dumps([rid, key, amount]) + '\n')
print(f"{len(races)} races from two summer batches")
