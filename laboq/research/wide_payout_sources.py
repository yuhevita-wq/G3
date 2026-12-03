"""Extract only fully confirmed three-pair wide results from the historical source archive."""
import csv, io, itertools, json, re, sys, zipfile
from collections import defaultdict

out = {}
with zipfile.ZipFile(sys.argv[1]) as source:
    for name in source.namelist():
        if not name.startswith('raw/') or not re.search(r'202[56].*\.zip$', name):
            continue
        with zipfile.ZipFile(io.BytesIO(source.read(name))) as raw:
            def rows(filename):
                with raw.open(filename) as f:
                    yield from csv.DictReader(io.TextIOWrapper(f, encoding='utf-8-sig'))
            paid, positions = defaultdict(dict), defaultdict(dict)
            for row in rows('payouts.csv'):
                if row['ticket_type'] == 'ワイド' and row['status'] == 'paid' and re.fullmatch(r'[1-9]=[1-9]', row['combination']):
                    paid[row['race_id']]['-'.join(sorted(row['combination'].split('=')))] = int(row['payout_yen'])
            for row in rows('results.csv'):
                if row['finish_position'] in {'1','2','3'}:
                    positions[row['race_id']][row['car_no']] = row['finish_position']
            for rid, pairs in paid.items():
                pos = positions[rid]
                if sorted(pos.values()) == ['1','2','3'] and set(pairs) == {'-'.join(x) for x in itertools.combinations(sorted(pos), 2)} and min(pairs.values()) >= 100:
                    out[rid] = pairs
print(json.dumps(out, ensure_ascii=False))
