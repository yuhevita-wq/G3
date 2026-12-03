"""Independent Python projections, selection, money and chronological selection audit."""
import gzip,json,itertools,collections,hashlib,math,pathlib
root=pathlib.Path('/workspace/work/laboq-difficulty-20261107')
report=json.loads((root/'research-hqr2/report.json').read_text())
policy=json.loads((root/'research-hqr2/policy.json').read_text())
def stream(p):
 with gzip.open(p,'rt') as f:
  for l in f:yield json.loads(l)
races={r['id']:{k:r[k] for k in ['entries','frameByCar','payouts']} for r in stream('/workspace/work/laboq-v9/study.jsonl.gz')}
# Include only protocol sources; original:all is an unplanned preparation-only control.
sources=['haruq-v24','original:length-interval','original:length-field-day','original:divisions','expanded:length-interval','expanded:length-field-day','expanded:divisions','expanded:all']
kindids=[('trifecta-original','trifecta','original'),('trifecta-top2-reverse','trifecta','reverse'),('trifecta-permutations','trifecta','permute'),('trio','trio','original'),('exacta-12','exacta','12'),('exacta-fold','exacta','fold'),('quinella-12','quinella','12'),('quinella-all-pairs','quinella','pairs'),('wide-12','wide','12'),('wide-13','wide','13'),('wide-23','wide','23'),('wide-all-pairs','wide','pairs'),('frame-exacta','frameExacta','12'),('frame-exacta-fold','frameExacta','fold'),('frame-quinella','frameQuinella','12')]
def keyof(kind,x):return '-'.join(map(str,sorted(x) if kind in ['trio','quinella','wide','frameQuinella'] else x))
def blank():return dict(races=0,hits=0,points=0,stake=0,paid=0)
def paid(r,c):return sum(races[r['id']]['payouts'][c['kind']]['payouts'].get(k,0) for k in c['keys']) if c else 0
def add(e,c,cash):
 e['races']+=1;e['hits']+=cash>0;e['points']+=c['points'];e['stake']+=c['points']*100;e['paid']+=cash
cells={};prepared=collections.Counter()
for r in stream(root/'sources.jsonl.gz'):
 prepared[r['sourceId']]+=1
 if r['sourceId'] not in sources:continue
 phase='fit' if r['month']<='2026-02' else 'check' if r['month']=='2026-03' else None
 if phase:
  for c in r['candidates']:
   if c['available']:
    for context in c['contexts']:add(cells.setdefault(context,{'fit':blank(),'check':blank()})[phase],c,paid(r,c))
assert {k:v for k,v in cells.items() if k.startswith(policy['sourceId']+'|')}==policy['cells']
def ret(e):return e['paid']/e['stake'] if e['stake'] else 0
def wilson(e):
 n=e['races'];p=e['hits']/n;z=1.96
 return max(0,(p+z*z/(2*n)-z*math.sqrt(p*(1-p)/n+z*z/(4*n*n)))/(1+z*z/n))
def select(cs,param):
 eligible=[]
 for c in cs:
  if not c['available']:continue
  ctx=next((k for k in c['contexts'] if k in cells and cells[k]['fit']['races']>=param['minimumFit'] and cells[k]['check']['races']>=param['minimumCheck']),None)
  if not ctx:continue
  s=cells[ctx]
  if not(ret(s['fit'])>param['minimumRoi'] and ret(s['check'])>param['minimumRoi']):continue
  cap=min(wilson(s['fit']),wilson(s['check'])) if param['capture']=='lower' else s['check']['hits']/s['check']['races']
  eligible.append((c,ctx,cap,ret(s['check'])))
 equivalent={}
 for x in eligible:
  key=x[0]['coverageHex'];prev=equivalent.get(key)
  if prev is None or (-x[3],x[0]['points'],x[0]['id'])<(-prev[3],prev[0]['points'],prev[0]['id']):equivalent[key]=x
 eligible=list(equivalent.values());broad=[]
 for x in eligible:
  a=int(x[0]['coverageHex'],16)
  if not any(int(y[0]['coverageHex'],16)!=a and (int(y[0]['coverageHex'],16)&a)==a for y in eligible):broad.append(x)
 broad.sort(key=lambda x:(-x[2],-x[0]['coverageCount'],-x[3],x[0]['points'],x[0]['id']))
 return (broad[0][0],broad[0][1]) if broad else (None,None)
params=[dict(id=f'capture-{cap}-n{n}-r{roi:g}',minimumFit=n,minimumCheck=30 if n==60 else 50,minimumRoi=roi,capture=cap) for n in [60,100] for roi in [1,1.05] for cap in ['lower','rate']]
# Reconstruct logical event masks independently, cached by pre-race roster only.
maskcache={}
def masks_for(rr):
 cars=tuple(e['car'] for e in rr['entries'] if not e.get('absent'));frames={int(k):v for k,v in rr['frameByCar'].items()};key=(cars,tuple(sorted(frames.items())))
 if key in maskcache:return maskcache[key]
 maps={k:collections.defaultdict(int) for _,k,_ in kindids}
 for i,p in enumerate(itertools.permutations(cars,3)):
  for kind,m in maps.items():
   if kind=='wide':ks=[keyof(kind,x) for x in itertools.combinations(p,2)]
   elif kind.startswith('frame'):ks=[keyof(kind,[frames[p[0]],frames[p[1]]])] if p[0] in frames and p[1] in frames else []
   else:ks=[keyof(kind,p if kind in ['trifecta','trio'] else p[:2])]
   for k in ks:m[k]|=1<<i
 maskcache[key]=maps;return maps
def project(base,rule):
 for t in base:
  if rule=='original':yield t
  elif rule=='reverse':yield t;yield [t[1],t[0],t[2]]
  elif rule=='permute':yield from itertools.permutations(t)
  elif rule=='fold':yield t[:2];yield [t[1],t[0]]
  elif rule=='pairs':yield from itertools.combinations(t,2)
  elif rule=='13':yield [t[0],t[2]]
  elif rule=='23':yield t[1:]
  else:yield t[:2]
stats=collections.defaultdict(lambda:dict(targets=0,purchases=0,skips=0,hits=0,points=0,stake=0,paid=0,profit=0));hashes=collections.defaultdict(hashlib.sha256);rows=0;projectionChecks=0;containment=0;choiceChecks=0
ledger=iter(stream(root/'research-hqr2/ledger.jsonl.gz'))
for r in stream(root/'sources.jsonl.gz'):
 if r['sourceId'] not in sources:continue
 rr=races[r['id']];assert r['payouts']==rr['payouts'];base=[list(map(int,k.split('-'))) for k in r['baseKeys']];maps=masks_for(rr)
 for c,(cid,kind,rule) in zip(r['candidates'],kindids):
  assert c['id']==cid and c['kind']==kind
  frame=kind.startswith('frame');ts=list(project(base,rule));frames={int(k):v for k,v in rr['frameByCar'].items()};missing=frame and any(v not in frames for t in ts for v in t)
  keys=sorted(set(keyof(kind,[frames[v] for v in t] if frame else t) for t in ts)) if not missing else []
  assert keys==c['keys'],(r['id'],r['sourceId'],cid,'projection')
  mask=0
  for k in keys:mask|=maps[kind].get(k,0)
  assert mask==int(c['coverageHex'],16) and mask.bit_count()==c['coverageCount'];projectionChecks+=1
  if c['available']:assert mask&int(r['candidates'][0]['coverageHex'],16)==int(r['candidates'][0]['coverageHex'],16);containment+=1
 phase='fit' if r['month']<='2026-02' else 'check' if r['month']=='2026-03' else 'selection' if r['month']=='2026-04' else 'evaluation'
 expected=[(r['sourceId']+'|fixed:'+c['id'],c,None) for c in r['candidates']]
 if r['month']>='2026-04':
  for p in params:
   c,ctx=select(r['candidates'],p);expected.append((r['sourceId']+'|'+p['id'],c,ctx));choiceChecks+=1
 for pid,c,ctx in expected:
  item=next(ledger);c=c if c and c['available'] else None;cash=paid(r,c);points=c['points'] if c else 0
  assert (item['id'],item['policy'],item['family'],item['kind'],item['keys'],item['points'],item['stake'],item['paid'])==(r['id'],pid,c['id'] if c else None,c['kind'] if c else None,c['keys'] if c else [],points,points*100,cash)
  if '|fixed:' not in pid:assert item['context']==ctx
  e=stats[(pid,phase)];e['targets']+=1;e['purchases']+=points>0;e['skips']+=not points;e['hits']+=cash>0;e['points']+=points;e['stake']+=points*100;e['paid']+=cash;e['profit']+=cash-points*100
  hashes[pid].update((json.dumps(item,separators=(',',':'),ensure_ascii=False)+'\n').encode());rows+=1
try:next(ledger);raise AssertionError('extra ledger rows')
except StopIteration:pass
for trial in report['rows']:
 for phase,values in trial['periods'].items():
  for k,v in stats[(trial['id'],phase)].items():assert values[k]==v,(trial['id'],phase,k)
 # JSON UTF-8 encoding and insertion order are retained; inputs are integer money.
 assert hashes[trial['id']].hexdigest()==trial['hash'],trial['id']
adaptive=[r for r in report['rows'] if r['type']=='adaptive'];qualified=[r for r in adaptive if r['periods']['selection']['profit']>0 and r['periods']['selection']['purchases']>=100]
rank=lambda r:(-r['periods']['selection']['hits'],-r['periods']['selection']['profit'],r['id'])
selected=sorted(qualified,key=rank)[0] if qualified else sorted(adaptive,key=lambda r:(-r['periods']['selection']['profit'],)+rank(r))[0]
assert selected['id']==report['selectedId'] and policy['sourceId']==selected['sourceId']
output=dict(success=True,preparedSources=dict(prepared),preparationOnlyNotTested=['original:all'],analyzedSources=8,experiments=len(report['rows']),races=8192,projectionChecks=projectionChecks,containmentChecks=containment,perRaceAdaptiveChecks=choiceChecks,ledgerRows=rows,policyCellChecks=len(policy['cells']),selectionUsesAprilOnly=True,mismatches=0)
(root/'checks/independent-audit.json').write_text(json.dumps(output,indent=2));print(json.dumps(output))
