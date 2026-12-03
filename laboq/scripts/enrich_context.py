#!/usr/bin/env python3
"""Reproduce historical roles, race peers and verified line relationships without changing results."""
import argparse,collections,csv,hashlib,io,json,pathlib,re,sqlite3,zipfile,subprocess
p=argparse.ArgumentParser();p.add_argument('--sqlite',required=True);p.add_argument('--repo',required=True);p.add_argument('--sources',required=True);a=p.parse_args()
root=pathlib.Path(__file__).resolve().parents[1]/'public/data';catalog=json.loads((root/'catalog.json').read_text());ids={r['rider_key']:r['id'] for r in catalog['riders']}
c=sqlite3.connect(a.sqlite);c.row_factory=sqlite3.Row;records=list(c.execute('select * from appearances order by race_date,race_id,car_no'));races=collections.defaultdict(list)
for r in records:races[r['race_id']].append(r)
formations=collections.defaultdict(set);source_counts=collections.Counter()
def consume(rows):
 for row in rows:
  rid=row.get('race_id');s=row.get('predicted_line_formation','').strip()
  if rid not in races or not s or row.get('line_status')!='published':continue
  try:
   lines=tuple(tuple(int(x) for x in line.split('-')) for line in s.split('/'))
   flat=[x for line in lines for x in line];expected={r['car_no'] for r in races[rid]}
   if len(flat)!=len(set(flat)) or set(flat)!=expected:source_counts['invalid_line_candidates']+=1;continue
   if any(not l for l in lines):continue
   # Line presentation order is irrelevant; order within each line is preserved.
   formations[rid].add(tuple(sorted(lines)))
  except ValueError:source_counts['invalid_line_candidates']+=1
for source in json.loads(pathlib.Path(a.sources).read_text()):
 path=pathlib.Path(a.repo)/source
 if path.suffix=='.zip':
  with zipfile.ZipFile(path) as z:
   for name in z.namelist():
    if name.rsplit('/',1)[-1]=='races.csv':consume(csv.DictReader(io.StringIO(z.read(name).decode('utf-8-sig'))))
 else:
  with path.open(encoding='utf-8-sig',newline='') as f:consume(csv.DictReader(f))
existing={r['id']:json.loads((root/'riders'/f"{r['id']}.json").read_text()) for r in catalog['riders']};offset=collections.Counter();stats=collections.Counter();new=collections.defaultdict(list);date_roles=collections.Counter()
def role(pos,size):return 'solo' if size==1 else 'lead' if pos==1 else 'second' if pos==2 else 'tail'
for rid,rr in races.items():
 cars={r['car_no']:ids[r['rider_key']] for r in rr};valid=formations.get(rid,set());lines=next(iter(valid)) if len(valid)==1 else None
 if lines:
  # Reject contradictory saved position metadata rather than silently overriding it.
  for r in rr:
   line=next(l for l in lines if r['car_no'] in l)
   if r['line_position'] and r['line_size'] and (int(r['line_position'])!=line.index(r['car_no'])+1 or int(r['line_size'])!=len(line)):
    lines=None;stats['line_metadata_conflict_races']+=1;break
 if lines:stats['verified_line_races']+=1
 elif len(valid)>1:stats['line_source_conflict_races']+=1
 peerrows=[[ids[r['rider_key']],r['rank'],r['started']] for r in rr]
 for r in rr:
  k=ids[r['rider_key']];old=existing[k][offset[k]][:11];offset[k]+=1
  expected=[r['race_date'],catalog['tracks'].index(r['track']),catalog['types'].index(r['race_type']),r['meeting_day_no'],r['meeting_grade'],r['rider_class'],r['started'],r['nonstarter'],r['unknown_result'],r['rank']]
  assert old[:10]==expected,(rid,r['car_no'],'history mismatch')
  ro=None;pos=None;size=None;front=None;members=None
  if lines:
   line=next(l for l in lines if r['car_no'] in l);pos=line.index(r['car_no'])+1;size=len(line);members=[cars[x] for x in line];front=members[pos-2] if pos>1 else None;ro=role(pos,size)
  elif len(valid)<=1:
   try:
    pos=int(r['line_position']);size=int(r['line_size']);assert 1<=pos<=size<=9
    ro=role(pos,size)
    if size==1:members=[k]
   except (ValueError,TypeError,AssertionError):pos=None;size=None
  if ro:stats['role_known_entries']+=1;date_roles[r['race_date']]+=1
  else:stats['role_unknown_entries']+=1
  if members is not None:stats['line_known_entries']+=1
  stats['entries']+=1
  # 11 race ID, 12 role, 13 position, 14 size, 15 front rider ID,
  # 16 ordered line member IDs (null=unknown), 17 race peers [ID,rank,started].
  new[k].append(old+[rid,ro,pos,size,front,members,[x for x in peerrows if x[0]!=k]])
for k,history in existing.items():
 assert offset[k]==len(history)
 path=root/'riders'/f'{k}.json';path.write_text(json.dumps(new[k],ensure_ascii=False,separators=(',',':')))
# Archive cards reuse the exact same verified formation; no extra network request.
for file in (root/'days').glob('*.json'):
 day=json.loads(file.read_text())
 for race in day:
  candidates=formations.get(race['id'],set());rr=races.get(race['id'],[])
  # Presence is checked from generated history so metadata conflicts remain unavailable.
  if rr:
   index=next((x for x in new[ids[rr[0]['rider_key']]] if x[11]==race['id']),None)
   if index and index[16] is not None and len(candidates)==1:
    race['lines']=[list(l) for l in next(iter(candidates))]
   else:race['lines']=None
 file.write_text(json.dumps(day,ensure_ascii=False,separators=(',',':')))
catalog['history_schema_version']=3
report={'period':['2025-01-01','2026-10-31'],'source':'saved race entries and published predicted line formations','source_repository':'yuhevita-wq/keirin-market-analysis-','source_commit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=a.repo,text=True).strip(),'source_paths':json.loads(pathlib.Path(a.sources).read_text()),'counts':dict(stats),'invalid_candidates':dict(source_counts),'sqlite_sha256':hashlib.sha256(pathlib.Path(a.sqlite).read_bytes()).hexdigest(),'date_role_known_entries':dict(sorted(date_roles.items()))}
catalog['context_summary']=report
(root/'catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,separators=(',',':')))
(root/'context-audit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps({'counts':dict(stats),'invalid':dict(source_counts)},ensure_ascii=False))
