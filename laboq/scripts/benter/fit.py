import gzip,json,pathlib,hashlib
import numpy as np
from scipy.optimize import minimize
from scipy.special import logsumexp
root=pathlib.Path('/workspace/work/laboq-benter-20261108');records=[];dig=hashlib.sha256()
for line in gzip.open(root/'prepared.jsonl.gz','rt'):
 r=json.loads(line)
 if r['month']<='2026-03':
  dig.update(line.encode());records.append({k:r[k] for k in ['id','date','month','features','ratable','cars','keys','q','win','target','winnerCar']})
train=[r for r in records if r['month']<='2026-02' and all(r['ratable'])];cal=[r for r in records if r['month']=='2026-03' and all(r['ratable'])]
D=len(train[0]['features'][0]);allX=np.concatenate([r['features'] for r in train]);mean=allX.mean(0);scale=allX.std(0);scale[scale<1e-7]=1
X=np.zeros((len(train),9,D));valid=np.zeros((len(train),9),dtype=bool);y=[]
for k,r in enumerate(train):n=len(r['cars']);X[k,:n]=(np.array(r['features'])-mean)/scale;valid[k,:n]=True;y.append(r['cars'].index(r['winnerCar']))
y=np.array(y)
def fundamental_loss(beta):
 scores=np.einsum('rnd,d->rn',X,beta);scores=np.where(valid,scores,-1e100);l=scores-logsumexp(scores,axis=1)[:,None];p=np.exp(l);p[np.arange(len(y)),y]-=1
 return -l[np.arange(len(y)),y].sum()+.01*np.dot(beta,beta),np.einsum('rn,rnd->d',p,X)+.02*beta
fund=minimize(fundamental_loss,np.zeros(D),jac=True,method='L-BFGS-B',options={'maxiter':1500,'ftol':1e-12,'gtol':1e-7});assert fund.success,fund.message
beta=fund.x
def fwin(r):
 z=((np.array(r['features'])-mean)/scale)@beta;return np.exp(z-logsumexp(z))
def ranks(p,cars,keys,gamma,delta):
 lp=np.log(np.maximum(p,1e-300));a=np.array([[cars.index(int(v)) for v in k.split('-')] for k in keys]);i,j,k=a.T;u=gamma*lp;v=delta*lp
 second=np.array([logsumexp(np.delete(u,t)) for t in range(len(p))]);third=np.array([[logsumexp(np.delete(v,[a,b])) if a!=b else 0 for b in range(len(p))] for a in range(len(p))]);log=lp[i]+u[j]-second[i]+v[k]-third[i,j];return np.exp(log-logsumexp(log))
def rankfit(rs,ps):
 logs=[np.log(np.maximum(p,1e-300)) for p in ps];orders=[[r['cars'].index(int(v)) for v in r['win'].split('-')] for r in rs]
 def fun(t):
  loss=0.;grad=np.zeros(2)
  for lp,(a,b,c) in zip(logs,orders):
   for dim,(skip,target) in enumerate([([a],b),([a,b],c)]):
    remain=np.array([i for i in range(len(lp)) if i not in skip]);z=t[dim]*lp[remain];weights=np.exp(z-logsumexp(z));loss+=logsumexp(z)-t[dim]*lp[target];grad[dim]+=weights@lp[remain]-lp[target]
  return loss,grad
 fit=minimize(fun,[1.,1.],jac=True,method='BFGS',options={'gtol':1e-6,'maxiter':500})
 assert np.max(np.abs(fun(fit.x)[1]))<1e-3,(fit.message,fun(fit.x)[1]);return fit.x
ftrain=[fwin(r) for r in train];gF,dF=rankfit(train,ftrain)
fcal=[fwin(r) for r in cal];qwin=[]
for r in cal:
 q=np.zeros(len(r['cars']))
 for key,v in zip(r['keys'],r['q']):q[r['cars'].index(int(key.split('-')[0]))]+=v
 qwin.append(q)
def fitlogit(fs,qs,targets,marketOnly=False):
 width=max(len(f) for f in fs);Z=np.zeros((len(fs),width,1 if marketOnly else 2));mask=np.zeros((len(fs),width),bool);Y=np.array(targets)
 for n,(f,q) in enumerate(zip(fs,qs)):
  size=len(f);mask[n,:size]=True;Z[n,:size]=np.log(np.maximum(q,1e-300))[:,None] if marketOnly else np.column_stack([np.log(np.maximum(f,1e-300)),np.log(np.maximum(q,1e-300))])
 def objective(co):
  scores=np.where(mask,np.einsum('rnd,d->rn',Z,co),-1e100);lp=scores-logsumexp(scores,axis=1)[:,None];p=np.exp(lp);p[np.arange(len(Y)),Y]-=1
  return -lp[np.arange(len(Y)),Y].sum(),np.einsum('rn,rnd->d',p,Z)
 fit=minimize(objective,[1.] if marketOnly else [0.,1.],jac=True,method='BFGS',options={'gtol':1e-6,'maxiter':500});assert np.max(np.abs(objective(fit.x)[1]))<1e-3,(fit.message,objective(fit.x)[1]);return fit.x
winTargets=[r['cars'].index(r['winnerCar']) for r in cal];aR,bR=fitlogit(fcal,qwin,winTargets)
combinedWin=[]
for f,q in zip(fcal,qwin):z=aR*np.log(f)+bR*np.log(q);combinedWin.append(np.exp(z-logsumexp(z)))
gC,dC=rankfit(cal,combinedWin)
fjoint=[ranks(f,r['cars'],r['keys'],gF,dF) for r,f in zip(cal,fcal)];aJ,bJ=fitlogit(fjoint,[r['q'] for r in cal],[r['target'] for r in cal]);marketTemp=fitlogit(fjoint,[r['q'] for r in cal],[r['target'] for r in cal],True)[0]
model={'version':'LABOQ_BENTER_1994_KEIRIN_V1','sourceId':'haruq-current75','theoryOriginCommit':'b8f0380e63184ffb7db81fe748aa6d51d6f07022','fundamentalEnd':'2026-02-28','combinationEnd':'2026-03-31','featureNames':json.load(open(root/'features.json')),'featureMean':mean.tolist(),'featureScale':scale.tolist(),'beta':beta.tolist(),'fundamentalRank':{'gamma':float(gF),'delta':float(dF)},'riderCombination':{'alpha':float(aR),'beta':float(bR),'gamma':float(gC),'delta':float(dC)},'jointCombination':{'alpha':float(aJ),'beta':float(bJ)},'marketTemperature':float(marketTemp),'trainingRaces':len(train),'combinationRaces':len(cal),'knownPeriodOnly':True,'finalOddsResearch':True,'poolImpactData':'not_acquired','kellyFraction':1/3,'sourcePdfSha256':'63f88205b1009f1c753a9d96139c2fcba935537480602eb1ab758bc2ec0a223c','trainingInputDigest':dig.hexdigest(),'fundamentalOptimizer':{'success':bool(fund.success),'iterations':int(fund.nit),'gradientMax':float(np.max(np.abs(fundamental_loss(beta)[1])))}}
(root/'model.json').write_text(json.dumps(model,ensure_ascii=False,indent=2));(root/'checks/fit-frozen.json').write_text(json.dumps({'modelFrozenThroughMarch':True,'evaluationMonthsNotUsed':True,'trainingRaces':len(train),'combinationRaces':len(cal),'parameters':{k:model[k] for k in ['fundamentalRank','riderCombination','jointCombination','marketTemperature']}},indent=2));print(json.dumps({k:model[k] for k in ['trainingRaces','combinationRaces','fundamentalRank','riderCombination','jointCombination','marketTemperature']},indent=2))
