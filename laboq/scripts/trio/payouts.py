"""Merge published payouts without silently resolving source conflicts."""
import csv
import gzip
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

source, output = map(Path, sys.argv[1:])
observations = defaultdict(lambda: defaultdict(set))
for path in sorted(source.rglob('payouts.csv')):
    with path.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            if row['race_date'] < '2025-07-01' or row['race_date'] > '2026-06-30':
                continue
            if row['bet_code'] not in ('trio', 'trifecta'):
                continue
            parts = re.findall(r'[1-9]', row['combination'])
            if row['bet_code'] == 'trio':
                parts.sort()
            item = (row['status'], '-'.join(parts), row['payout_yen'])
            observations[row['race_id']][row['bet_code']].add(item)

counts = Counter()
with gzip.open(output, 'wt', encoding='utf-8') as stream:
    for race_id, wagers in observations.items():
        if any(len(wagers[k]) != 1 for k in ('trio', 'trifecta')):
            counts['missing_or_multiple'] += 1
            continue
        (t_status, trio, trio_yen), = wagers['trio']
        (o_status, ordered, ordered_yen), = wagers['trifecta']
        if (t_status != 'paid' or o_status != 'paid' or len(set(trio.split('-'))) != 3
                or '-'.join(sorted(ordered.split('-'))) != trio
                or not trio_yen.isdigit() or not ordered_yen.isdigit()):
            counts['invalid'] += 1
            continue
        stream.write(json.dumps([race_id, trio, int(trio_yen), ordered, int(ordered_yen)]) + '\n')
        counts['verified_single_result'] += 1
print(dict(counts))
