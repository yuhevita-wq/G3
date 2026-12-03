"""Independent NumPy probabilities, candidate construction, and cash audit."""
import gzip,json,pathlib,itertools,collections,math
import numpy as np
from scipy.special import logsumexp
root=pathlib.Path('/workspace/work/laboq-benter-20261108');model=json.load(open(root/'model.json'));report=json.load(open(root/'report.json'));samples={r['id']:r['p'] for r in json.load(open(root/'checks/production-vectors.json'))} if (root/'checks/production-vectors.json').exists() else {}
def rows(path):
 with gzip.open(path,'rt') as f:
  for l in f:yield json.loads(l)
ledger=iter(rows(root/'ledger.jsonl.gz'));axes=['track','type','length','role'];kinds=['trifecta','trio','exacta','quinella','wide','frameExacta','frameQuinella'];modes=['joint','rider','fundamental','market','calibratedMarket'];stats=collections.defaultdict(lambda:collections.Counter());ll=collections.defaultdict(lambda:collections.Counter());vectors=0;count=0;fitmom=np.zeros(2);calmom=0.;mean=np.array(model['featureMean']);scale=np.array(model['featureScale']);beta=np.array(model['beta']);trainX=[]
def soft(x):return np.exp(x-logsumexp(x))
def harville(cars,p,podiums,g,d):
 v2=p**g;v3=p**d;ix={v:i for i,v in enumerate(cars)};out=[]
 for t in podiums:
  a,b,c=[ix[v] for v in t];out.append(p[a]*v2[b]/sum(v2[j] for j in range(len(p)) if j!=a)*v3[c]/sum(v3[j] for j in range(len(p)) if j not in [a,b]))
 out=np.array(out);return out/out.sum()
def key(kind,t):return '-'.join(map(str,sorted(t) if kind in ['trio','quinella','wide','frameQuinella'] else t))
def project(d,podiums,frames):
 out=collections.defaultdict(float)
 if d is None:return out
 for t,p in zip(podiums,d):
  for kind in kinds:
   ts=list(itertools.combinations(t,2)) if kind=='wide' else [t if kind in ['trifecta','trio'] else t[:2]]
   for v in ts:
    if kind.startswith('frame'):
     if any(str(c) not in frames for c in v):continue
     v=[frames[str(c)] for c in v]
    out[(kind,key(kind,v))]+=p
 return out
for r in rows(root/'prepared.jsonl.gz'):
 cars=r['cars'];podiums=[tuple(map(int,k.split('-'))) for k in r['keys']];X=(np.array(r['features'])-mean)/scale;f=soft(X@beta);gf=model['fundamentalRank'];F=harville(cars,f,podiums,gf['gamma'],gf['delta']);q=np.array(r['q']);Qtemp=soft(model['marketTemperature']*np.log(q));ratable=all(r['ratable'])
 if r['month']<='2026-02' and ratable:trainX.extend(r['features'])
 if ratable:
  qw=np.array([sum(p for t,p in zip(podiums,q) if t[0]==car) for car in cars]);rc=model['riderCombination'];cw=soft(rc['alpha']*np.log(f)+rc['beta']*np.log(qw));R=harville(cars,cw,podiums,rc['gamma'],rc['delta']);jc=model['jointCombination'];J=soft(jc['alpha']*np.log(F)+jc['beta']*np.log(q))
 else:F=None;R=q;J=q
 ds=dict(joint=J,rider=R,fundamental=F,market=q,calibratedMarket=Qtemp)
 if r['id'] in samples:
  for mode,d in ds.items():
   actual=samples[r['id']][mode]
   if d is None:assert actual is None
   else:assert np.max(np.abs(np.array(actual)-d))<1e-11,(r['id'],mode)
  vectors+=1
 if r['month']=='2026-03' and ratable:
  fitmom+=np.array([J@np.log(F)-np.log(F[r['target']]),J@np.log(q)-np.log(q[r['target']])]);calmom+=Qtemp@np.log(q)-np.log(q[r['target']])
 phase='fundamental_fit' if r['month']<='2026-02' else 'combination_fit' if r['month']=='2026-03' else 'april' if r['month']=='2026-04' else 'evaluation';base=[tuple(map(int,k.split('-'))) for k in r['baseKeys']];allowed=collections.defaultdict(set)
 for t in base:
  allowed['trifecta'].add(key('trifecta',t));allowed['trio'].add(key('trio',t))
  for v in [t[:2],t[:2][::-1]]:allowed['exacta'].add(key('exacta',v))
  for v in itertools.combinations(t,2):allowed['quinella'].add(key('quinella',v));allowed['wide'].add(key('wide',v))
  frames=r['frameByCar']
  if all(str(c) in frames for c in t[:2]):
   v=[frames[str(c)] for c in t[:2]];allowed['frameExacta'].add(key('frameExacta',v));allowed['frameExacta'].add(key('frameExacta',v[::-1]));allowed['frameQuinella'].add(key('frameQuinella',v))
 for mode,d in ds.items():
  if d is not None and ratable:
   for p in [phase,r['month']]:ll[(mode,p)]['races']+=1;ll[(mode,p)]['logLikelihood']+=math.log(d[r['target']]);ll[(mode,p)]['uniformLogLikelihood']-=math.log(len(d))
  projection=project(d,podiums,r['frameByCar'])
  for scope in ['haruq','full']:
   selected=[]
   if d is not None:
    for kind in kinds:
     if r['payouts'][kind]['status']=='not_offered':continue
     keys=set(r['markets'][kind]['quotes']) if scope=='full' else allowed[kind]
     for k in keys:
      quote=r['markets'][kind]['quotes'].get(k)
      if quote and projection[(kind,k)]*quote['low']>1+1e-11:selected.append((kind,k))
   paid=sum(r['payouts'][kind]['payouts'].get(k,0) for kind,k in selected);stake=100*len(selected);expected=sum(100*projection[(kind,k)]*r['markets'][kind]['quotes'][k]['low'] for kind,k in selected)
   for cohort in ['operational']+(['common'] if ratable else []):
    for p in [phase,r['month']]:
     s=stats[(mode,scope,cohort,p)];s['targets']+=1;s['purchases']+=bool(selected);s['hits']+=paid>0;s['points']+=len(selected);s['stake']+=stake;s['paid']+=paid;s['expectedPayout']+=expected
   if r['month']>='2026-04':
    x=next(ledger);assert (x['id'],x['mode'],x['scope'],x['stake'],x['paid'])==(r['id'],mode,scope,stake,paid),(r['id'],mode,scope,'money')
    assert set(map(tuple,x['keys']))==set(selected),(r['id'],mode,scope,'keys');assert math.isclose(x['expectedPayout'],expected,rel_tol=1e-10,abs_tol=1e-6);count+=1
try:next(ledger);raise AssertionError('extra rows')
except StopIteration:pass
trainX=np.array(trainX);assert np.max(np.abs(trainX.mean(0)-mean))<1e-12;sc=trainX.std(0);sc[sc<1e-7]=1;assert np.max(np.abs(sc-scale))<1e-12
assert np.max(np.abs(fitmom))<1e-3 and abs(calmom)<1e-3,(fitmom,calmom)
for (mode,scope,cohort,p),s in stats.items():
 actual=report['stats']['/'.join([mode,scope,cohort,p])]
 for k,v in s.items():assert math.isclose(actual[k],v,rel_tol=1e-10,abs_tol=1e-5),(mode,scope,cohort,p,k)
for (mode,p),s in ll.items():
 actual=report['likelihood'][mode+'/'+p]
 for k,v in s.items():assert math.isclose(actual[k],v,rel_tol=1e-10,abs_tol=1e-6),(mode,p,k)
out={'success':True,'independentImplementation':'Python/NumPy; no production-code imports','races':8192,'models':5,'strategies':10,'productionProbabilityVectors':vectors,'perRaceCashAndTicketChecks':count,'marketModelMomentMax':float(max(np.max(np.abs(fitmom)),abs(calmom))),'featureScalingFromJanFebOnly':True,'mismatches':0};(root/'checks/independent-audit.json').write_text(json.dumps(out,indent=2));print(json.dumps(out))
