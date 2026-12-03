import pathlib,json,gzip,itertools,collections,math
root=pathlib.Path('/workspace/work/laboq-theory-reset-20261107');model=json.load(open(root/'model.json'));report=json.load(open(root/'report.json'))
def stream(p):
 with gzip.open(p,'rt') as f:
  for l in f:yield json.loads(l)
meta={r['id']:{k:r[k] for k in ['entries','frameByCar','lines','win','payouts','n']} for r in stream('/workspace/work/laboq-v9/study.jsonl.gz')};cells={};source=model['sourceId'];cases=[]
def roles(base):
 out={}
 for t in base:
  for i,v in enumerate(t):out[v]=out.get(v,0)|(1<<i)
 return out
def contexts(p,rs,n,lines):
 loc=lambda c:next((i for i,l in enumerate(lines or []) if c in l),-1)
 xs=[loc(c) for c in p];shape='unknown' if -1 in xs else 'same' if len(set(xs))==1 else '12' if xs[0]==xs[1] else '13' if xs[0]==xs[2] else '23' if xs[1]==xs[2] else 'separate'
 broad=str(n);coarse=broad+'/'+'.'.join(str(rs.get(c,0)) for c in p)
 return [broad,coarse,coarse+'/'+shape]
def podiums(m):return itertools.permutations([e['car'] for e in m['entries'] if not e.get('absent')],3)
for r in stream('/workspace/work/laboq-difficulty-20261107/sources.jsonl.gz'):
 if r['sourceId']!='haruq-v24':continue
 cases.append(r)
 if r['month']>'2026-03' or not r['baseKeys']:continue
 m=meta[r['id']];rs=roles([list(map(int,k.split('-'))) for k in r['baseKeys']])
 for p in podiums(m):
  hit='-'.join(map(str,p))==m['win']
  for key in contexts(p,rs,m['n'],m['lines']):
   x=cells.setdefault(key,dict(opportunities=0,hits=0));x['opportunities']+=1;x['hits']+=hit
assert cells==model['cells']
kinds=['trifecta','trio','exacta','quinella','wide','frameExacta','frameQuinella']
def keyof(kind,t):return '-'.join(map(str,sorted(t) if kind in ['trio','quinella','wide','frameQuinella'] else t))
ledger=iter(stream(root/'ledger.jsonl.gz'));totals=collections.defaultdict(lambda:collections.Counter());checks=0;probchecks=0
for r in cases:
 m=meta[r['id']];rs=roles([list(map(int,k.split('-'))) for k in r['baseKeys']]);dist=[]
 for p in podiums(m):
  ctx=contexts(p,rs,m['n'],m['lines']);b=cells[ctx[0]];w=b['hits']/b['opportunities']
  for key in ctx[1:]:
   if key in cells:e=cells[key];w=(e['hits']+200*w)/(e['opportunities']+200)
  dist.append((p,w))
 z=sum(w for p,w in dist);probs=collections.defaultdict(float)
 for p,w in dist:
  for kind in kinds:
   ts=list(itertools.combinations(p,2)) if kind=='wide' else [p if kind in ['trifecta','trio'] else p[:2]]
   for t in ts:
    if kind.startswith('frame'):
     if not all(str(c) in m['frameByCar'] for c in t):continue
     t=[m['frameByCar'][str(c)] for c in t]
    probs[(kind,keyof(kind,t))]+=w/z
 assert math.isclose(sum(probs[('trifecta',keyof('trifecta',p))] for p,w in dist),1,abs_tol=1e-10);probchecks+=1
 pool={}
 for c in r['candidates']:
  if c['kind']=='trifecta' and c['id']!='trifecta-original':continue
  if m['payouts'][c['kind']]['status']=='not_offered':continue
  for k in c['keys']:
   q=c['quotes'].get(k)
   if q:pool[(c['kind'],k)]=probs[(c['kind'],k)]*q['low']
 positive={k:v for k,v in pool.items() if v>1}
 rank=lambda key:(-pool[key],kinds.index(key[0]),key[1])
 groups={kind:sum(v-1 for k,v in positive.items() if k[0]==kind) for kind in kinds};best=min(kinds,key=lambda kind:(-groups[kind],kinds.index(kind)))
 for objective in ['profit','return','all']:
  selected=list(positive) if objective=='all' else sorted(pool,key=rank)[:1] if objective=='return' else [k for k in positive if k[0]==best]
  if not selected and pool:selected=sorted(pool,key=rank)[:1]
  x=next(ledger);assert x['id']==r['id'] and x['objective']==objective
  assert all(k[1] in r['baseKeys'] for k in selected if k[0]=='trifecta')
  assert set(map(tuple,x['keys']))==set(selected),(r['id'],objective,'keys')
  expected=100*sum(pool[k] for k in selected) if selected else None;paid=sum(m['payouts'][k[0]]['payouts'].get(k[1],0) for k in selected)
  assert x['stake']==len(selected)*100 and x['points']==len(selected) and x['paid']==paid
  assert x['expectedPayout'] is None if expected is None else math.isclose(x['expectedPayout'],expected,rel_tol=1e-10,abs_tol=1e-7)
  phase='training' if r['month']<='2026-03' else 'april' if r['month']=='2026-04' else 'evaluation'
  for key in [objective+'/'+phase,objective+'/'+r['month']]:
   s=totals[key];s['targets']+=1;s['purchases']+=len(selected)>0;s['hits']+=paid>0;s['points']+=len(selected);s['stake']+=100*len(selected);s['paid']+=paid;s['expectedPayout']+=expected or 0
  checks+=1
try:next(ledger);raise AssertionError('extra ledger')
except StopIteration:pass
for k,s in totals.items():
 for field,value in s.items():assert math.isclose(report['totals'][k][field],value,rel_tol=1e-10,abs_tol=1e-6),(k,field)
result=dict(success=True,modelCells=len(cells),coherentDistributions=probchecks,perRaceObjectiveAndCashChecks=checks,trainingIndependentOfPrices=True,modelAndActualMoneyNotMixed=True,mismatches=0)
(root/'checks/independent-audit.json').write_text(json.dumps(result,indent=2));print(result)
