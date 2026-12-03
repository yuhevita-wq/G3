import sqlite3,json,pathlib,collections,sys,unicodedata
src=sys.argv[1] if len(sys.argv)>1 else '/workspace/scratch/2ac6736ba9d3/keirin-databank/output/rider_results.sqlite'
root=pathlib.Path(__file__).resolve().parents[1]/'public/data'
c=sqlite3.connect(src);c.row_factory=sqlite3.Row
tracks=[r[0] for r in c.execute('select distinct track from appearances order by track')]
types=[r[0] for r in c.execute('select distinct race_type from appearances order by race_type')]
ti={v:i for i,v in enumerate(tracks)};ri={v:i for i,v in enumerate(types)}
riders=[dict(r) for r in c.execute('select * from riders order by rider_key')]
keys={r['rider_key']:i for i,r in enumerate(riders)}
for i,r in enumerate(riders):r['id']=i
hist=collections.defaultdict(list);days=collections.defaultdict(dict)
def bucket(raw):
 value=unicodedata.normalize('NFKC',raw or '').strip()
 return 'S' if value in ('SS','S1','S2') else 'A12' if value in ('A1','A2') else 'A3' if value=='A3' else None
race_classes={}
for r in c.execute('SELECT race_id,GROUP_CONCAT(DISTINCT rider_class) classes FROM appearances GROUP BY race_id'):
 classes=[bucket(x) for x in r['classes'].split(',')]
 race_classes[r['race_id']]=classes[0] if classes and all(x is not None and x==classes[0] for x in classes) else None
print('Verified race classifications',collections.Counter(race_classes.values()))
for r in c.execute('select * from appearances order by race_date,race_id,car_no'):
 k=keys[r['rider_key']]
 hist[k].append([r['race_date'],ti[r['track']],ri[r['race_type']],r['meeting_day_no'],r['meeting_grade'],r['rider_class'],r['started'],r['nonstarter'],r['unknown_result'],r['rank'],race_classes[r['race_id']]])
 races=days[r['race_date']]
 if r['race_id'] not in races:
  races[r['race_id']]={'id':r['race_id'],'date':r['race_date'],'track':r['track'],'type':r['race_type'],'day':r['meeting_day_no'],'grade':r['meeting_grade'],'no':int(r['race_id'][-2:]),'entries':[],'source':'archive'}
 races[r['race_id']]['entries'].append({'car':r['car_no'],'name':r['player_name'],'key':r['rider_key'],'pref':r['prefecture'],'term':r['term'],'class':r['rider_class'],'id':k,'absent':bool(r['nonstarter'])})
def save(p,x):p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':')))
for k,rows in hist.items():save(root/'riders'/f'{k}.json',rows)
for day,races in days.items():save(root/'days'/f'{day}.json',list(races.values()))
save(root/'catalog.json',{'tracks':tracks,'types':types,'riders':riders,'dates':sorted(days),'history_schema_version':2,'summary':json.load(open(pathlib.Path(src).parent/'summary.json'))})
print(len(days),'days;',len(riders),'riders;',sum(p.stat().st_size for p in root.rglob('*.json')),'bytes')
