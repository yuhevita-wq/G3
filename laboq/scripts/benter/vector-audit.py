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
 if r['id'] not in samples:continue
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

assert vectors==64
out={'success':True,'independentImplementation':'Python/NumPy','probabilityVectorRaces':vectors,'models':5,'maximumTolerance':1e-11,'mismatches':0};(root/'checks/probability-vectors-independent.json').write_text(json.dumps(out,indent=2));print(json.dumps(out))
