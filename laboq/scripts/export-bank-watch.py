"""Package the frozen observation ledger as small per-track Site assets."""
import hashlib,json,sys
from pathlib import Path

source=Path(sys.argv[1]);dest=Path(sys.argv[2])if len(sys.argv)>2 else Path('public/data/bank-watch');dest.mkdir(parents=True,exist_ok=True)
profiles=json.loads(source.read_text());by_track={};seen=set();riders=set();events=0;complete=0
eligibility={}
for p in profiles:
 track=p['track'];key=p['key'];assert (track,key)not in seen;seen.add((track,key));riders.add(key)
 assert key==f'{p["name"]}|{p["pref"]}|{p["term"]}'
 rows=[]
 for e in p['events']:
  assert e['key']==key and e['track']==track and e['bank']['mark']in ['◎','○']
  assert all(e['others'][a]['mark']not in ['◎','○']for a in ['type','length','role'])
  assert '2026-01-01'<=e['date']<='2026-10-31'
  comparison='complete'if all(e['others'][a]['n']>0 for a in ['type','length','role'])else 'partial'if any(e['others'][a]['n']>0 for a in ['type','length','role'])else 'none'
  rows.append(dict(raceId=e['raceId'],date=e['date'],no=e['raceNo'],type=e['raceType'],grade=e['grade'],day=e['day'],car=e['car'],riderClass=e['riderClass'],bank=e['bank'],others=e['others'],comparison=comparison,line=e['line'],linePosition=e['linePosition'],started=bool(e['started']),finish=e['finish']))
  events+=1;complete+=comparison=='complete'
 profile={k:p[k]for k in ['key','name','pref','term','track']};profile['events']=sorted(rows,key=lambda e:(e['date'],e['no'],e['car']))
 by_track.setdefault(track,{})[key]=profile
 eligibility.setdefault(track,{})[key]=dict(firstDate=min(e['date']for e in rows))
assert (len(riders),len(seen),events,complete)==(1979,8057,11552,9205)
index=dict(version='BANK_DISTINCT_WATCH_V1',release='20261104-v1',created='2026-11-04',periodStart='2026-01-01',periodEnd='2026-10-31',historyStart='2025-01-01',condition='none',sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),counts=dict(riders=len(riders),profiles=len(seen),events=events,complete=complete,partial=events-complete),tracks={})
for i,(track,ps)in enumerate(sorted(by_track.items())):
 name=f'track-{i:03}.json';data=json.dumps(dict(version=index['version'],track=track,profiles=ps),ensure_ascii=False,separators=(',',':')).encode();(dest/name).write_bytes(data)
 index['tracks'][track]=dict(file=name,profiles=len(ps),events=sum(len(p['events'])for p in ps.values()),sha256=hashlib.sha256(data).hexdigest())
(dest/'index.json').write_text(json.dumps(index,ensure_ascii=False,indent=2)+'\n')
(dest/'eligibility.json').write_text(json.dumps(dict(version='BANK_LEDGER_ELIGIBILITY_V1',sourceSha256=index['sourceSha256'],tracks=eligibility),ensure_ascii=False,separators=(',',':'))+'\n')
print(json.dumps(dict(index['counts'],tracks=len(by_track),bytes=sum(p.stat().st_size for p in dest.glob('*.json'))),ensure_ascii=False))
