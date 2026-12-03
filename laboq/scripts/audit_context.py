#!/usr/bin/env python3
import json,pathlib,collections
root=pathlib.Path(__file__).resolve().parents[1]/'public/data';catalog=json.loads((root/'catalog.json').read_text());counts=collections.Counter()
for r in catalog['riders']:
 rows=json.loads((root/'riders'/f"{r['id']}.json").read_text());assert rows==sorted(rows,key=lambda h:(h[0],h[11]))
 for h in rows:
  counts['entries']+=1;counts['starts']+=h[6];assert len(h)==18
  peerids=[p[0] for p in h[17]];assert len(peerids)==len(set(peerids));assert r['id'] not in peerids
  if h[16] is not None:
   ids=h[16];assert ids[h[13]-1]==r['id'];assert len(ids)==h[14];assert len(ids)==len(set(ids));assert all(i in peerids for i in ids if i!=r['id']);assert h[15]==(ids[h[13]-2] if h[13]>1 else None);counts['line_known']+=1
  counts['role_known' if h[12] else 'role_unknown']+=1
assert counts['entries']==323864;assert counts['starts']==323391
assert counts['role_known']==catalog['context_summary']['counts']['role_known_entries']
print(json.dumps(dict(counts)))
