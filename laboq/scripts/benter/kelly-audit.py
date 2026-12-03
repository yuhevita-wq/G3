import pathlib,json,math,itertools
import numpy as np
from scipy.optimize import minimize
root=pathlib.Path('/workspace/work/laboq-benter-20261108');cases=json.load(open(root/'checks/kelly-cases.json'));output=[]
def key(kind,t):return '-'.join(map(str,sorted(t) if kind in ['trio','quinella','wide','frameQuinella'] else t))
for case in cases:
 p=np.array(case['probabilities']);b=np.array(case['kelly']['fullKelly']);R=np.full((len(p),len(b)),-1.);frames=case['frames']
 for j,row in enumerate(case['rows']):
  for i,t in enumerate(case['podiums']):
   kind=row['kind'];ts=list(itertools.combinations(t,2)) if kind=='wide' else [t if kind in ['trifecta','trio'] else t[:2]];won=False
   for v in ts:
    if kind.startswith('frame'):v=[frames[str(c)] for c in v]
    won|=key(kind,v)==row['key']
   if won:R[i,j]+=row['odds']
 w=1+R@b;value=p@np.log(w);gradient=R.T@(p/w);assert np.min(w)>0 and np.sum(b)<=1 and np.min(b)>=0
 active=np.flatnonzero(b>1e-10);lam=np.mean(gradient[active]) if b.sum()>1-1e-6 and len(active) else 0.;kkt=max(np.max(np.abs(gradient[active]-lam)) if len(active) else 0.,np.max(np.maximum(gradient-lam,0.)))
 assert kkt<1e-4,(case['id'],kkt);assert abs(value-case['kelly']['fullLogGrowth'])<1e-10
 candidates=np.flatnonzero((b>1e-12)|(R.T@p>0))
 gap=0.
 if len(candidates):
  A=R[:,candidates]
  def fun(x):
   w=1+A@x
   if np.min(w)<=0:return 1e10,np.zeros_like(x)
   return -(p@np.log(w)),-A.T@(p/w)
  fit=minimize(fun,b[candidates],jac=True,bounds=[(0,1)]*len(candidates),constraints=[{'type':'ineq','fun':lambda x:1-1e-8-x.sum(),'jac':lambda x:-np.ones_like(x)}],method='SLSQP',options={'ftol':1e-12,'maxiter':500});gap=-fit.fun-value;assert abs(gap)<1e-7,(case['id'],gap)
 frac=np.array(case['kelly']['fractions']);assert np.max(np.abs(frac-b/3))<1e-12
 output.append({'id':case['id'],'assets':len(b),'active':len(active),'globalKKTResidual':float(kkt),'scipyObjectiveGap':float(gap),'converged':case['kelly']['converged']})
(root/'checks/kelly-independent.json').write_text(json.dumps({'success':True,'assumption':'price taking, no pool-impact proof','cases':output},indent=2));print(output)
