"""Stage x market specialist experiment. Frozen round-1 rate calculation; no live betting."""
import sys, os, json, itertools, re, sqlite3
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np
import pandas as pd
import joblib
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import log_loss, brier_score_loss
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"laboq_g3_specialist"))
import train as v1
src=v1.src
OUT=Path("g3_round2_output"); OUT.mkdir(exist_ok=True)
v1.OUT=OUT; src.OUT=OUT
v1.CACHE=OUT/"cache";src.CACHE=v1.CACHE;v1.CACHE.mkdir(exist_ok=True)
STAGES=["初日特選","一次予選","二次予選","予選（詳細不明）","選抜","一般","特選","特秀","準決勝","決勝","その他"]
def stage(raw):
    s=src.norm(raw)
    if re.search("初日特選|初特選|初特",s):return "初日特選"
    if re.search("一次予選|1次予選|一予",s):return "一次予選"
    if re.search("二次予選|2次予選|二予",s):return "二次予選"
    if re.search("準決勝|準決",s):return "準決勝"
    if "決勝" in s:return "決勝"
    if re.search("特別優秀|特秀|優秀",s):return "特秀"
    if "特選" in s:return "特選"
    if "選抜" in s:return "選抜"
    if "一般" in s:return "一般"
    if "予選" in s:return "予選（詳細不明）"
    return "その他"
src.stage=stage
KS=(1,2,3,4,5,6,8,10,12)
def actual_lines(races):
    out={}
    for y in (2025,2026):
        with sqlite3.connect(v1.CACHE/f"g3_{y}.sqlite") as db:
            for rid,raw in db.execute("SELECT race_id,predicted_line_formation FROM races"):
                groups={}
                for i,part in enumerate(src.norm(raw).split("/")):
                    for c in re.findall(r"\d+",part):groups[int(c)]=i
                out[str(rid)]=groups
    for r in races:
        g=out.get(r["id"],{})
        assert set(g)==set(r["cars"]),r["id"]
        r["line_groups"]=g
def combo_indices(r,bet):
    n=len(r["cars"]); width,ordered=src.BET[bet]
    if ordered:return np.asarray(list(itertools.permutations(range(n),width)),dtype=np.int16)
    # For unordered combinations sort slots by frozen rate rank, not car number.
    order=np.argsort([-f["rate"] for f in r["features"]],kind="stable")
    return np.asarray(list(itertools.combinations(order,width)),dtype=np.int16)
def combo_features(r,bet):
    f=r["features"]; ix=combo_indices(r,bet)
    keys=["rate","rate_rank","rate_count","rate_gap","score_gap","score_center","line_position","line_size","leader_score","line_mean_score"]
    x=np.array([[row[k] for k in keys] for row in f],dtype=np.float32)
    a=x[ix]
    g=np.array([r["line_groups"][c] for c in r["cars"]])
    globalx=[len(f),f[0]["rate_std"],f[0]["line_count"]]
    v=[a.reshape(len(ix),-1),np.tile(globalx,(len(ix),1))]
    for i,j in itertools.combinations(range(ix.shape[1]),2):
        v.append(np.column_stack([a[:,i,0]*a[:,j,0],a[:,i,0]-a[:,j,0],(g[ix[:,i]]==g[ix[:,j]]).astype(float)]))
    x0=np.column_stack(v).astype(np.float32)
    ctx=np.tile([float(r["stage"]==s) for s in STAGES]+[f[0]["race_no"]],(len(ix),1))
    xx=np.column_stack([x0,ctx]).astype(np.float32)
    keys=[tuple(r["cars"][i] for i in a) for a in ix]
    if not src.BET[bet][1]:keys=[tuple(sorted(t)) for t in keys]
    winners=src.expected(r["podium"],bet)
    y=np.array([t in winners for t in keys],dtype=np.int8)
    return xx,x0.shape[1],keys,y
def options(mp,r,bet):
    width,ordered=src.BET[bet];rank=sorted(mp,key=lambda t:(-mp[t],t))
    rate_order=sorted(r["cars"],key=lambda c:(-r["features"][r["cars"].index(c)]["rate"],c))
    axes=defaultdict(float)
    for t,p in mp.items():
        for c in (t[:1] if ordered else t):axes[c]+=p
    axis=max(axes,key=lambda c:(axes[c],-c))
    choices={"rank":rank,"model_axis":[t for t in rank if (t[0]==axis if ordered else axis in t)]}
    if ordered:choices["model_axis_both"]=[t for t in rank if axis in t[:2]]
    for i,c in enumerate(rate_order[:3],1):
        choices[f"rate{i}_axis"]=[t for t in rank if (t[0]==c if ordered else c in t)]
        if ordered:choices[f"rate{i}_both"]=[t for t in rank if c in t[:2]]
    if bet=="3連複":
        ps=defaultdict(float)
        for t,p in mp.items():
            for pair in itertools.combinations(t,2):ps[tuple(sorted(pair))]+=p
        ab=max(ps,key=lambda t:(ps[t],tuple(-v for v in t)))
        choices["model_two_axis"]=[t for t in rank if set(ab)<=set(t)]
        for i,j in itertools.combinations(range(3),2):
            ab={rate_order[i],rate_order[j]}
            choices[f"rate{i+1}{j+1}_two_axis"]=[t for t in rank if ab<=set(t)]
    for z,seq in choices.items():
        for k in KS:
            if len(seq)>=k:yield z,k,seq[:k]
def main():
    raw=src.load()
    races,cov,hist=v1.load_rates([r for r in raw if not re.search("A級|チャレンジ|ガールズ|女子",r["exact_type"])])
    actual_lines(races)
    phases=np.array([v1.phase(r["date"]) for r in races])
    assert min(Counter(phases).values())>=100
    audit=dict(coverage=cov,history_sources=hist,splits=dict(Counter(phases)),exact_type_mapping=dict(sorted({r["exact_type"]:r["stage"] for r in races}.items())),stage_counts={s:dict(Counter(r["stage"] for r,p in zip(races,phases) if p==s)) for s in set(phases)},rate_status="unchanged_round1_proxy_not_certified_live_parity",test_reused=True)
    (OUT/"audit_round2.json").write_text(json.dumps(audit,ensure_ascii=False,indent=2));print("audit",json.dumps(audit,ensure_ascii=False),flush=True)
    # Same round-1 line model, trained only on the old training partition.
    df=pd.DataFrame([f for r in races for f in r["features"]]);off=np.r_[0,np.cumsum([len(r["cars"]) for r in races])]
    rr=np.repeat(np.arange(len(races)),np.diff(off));fitmask=phases[rr]=="train"
    y=np.array([r["podium"].index(c) if c in r["podium"] else 3 for r in races for c in r["cars"]])
    cols=["rate","rate_rank","rate_count","exact_class","rate_gap","rate_std","rate_mean","field"]+list(src.LINE)+["score_gap","score_center","style","rider_class"]
    X,known=src.matrix(df,cols,fitmask)
    old=HistGradientBoostingClassifier(max_iter=100,max_leaf_nodes=15,min_samples_leaf=40,l2_regularization=8,random_state=42,early_stopping=False).fit(X[fitmask],y[fitmask])
    p=np.clip(old.predict_proba(X),1e-9,1);p/=p.sum(axis=1,keepdims=True)
    idx=np.flatnonzero(phases!="train");n=len(idx);es=phases[idx]
    tr=es=="policy";va=es=="validation";te=es=="test";train_race=phases=="train"
    desc=pd.DataFrame([dict(stage=races[ix]["stage"],field=len(races[ix]["cars"]),rate_std=races[ix]["features"][0]["rate_std"],line_count=races[ix]["features"][0]["line_count"],race_no=races[ix]["features"][0]["race_no"],rate_gap=np.sort([v["rate"] for v in races[ix]["features"]])[-1]-np.sort([v["rate"] for v in races[ix]["features"]])[-2],line_max=max(v["line_size"] for v in races[ix]["features"])) for ix in idx])
    oldmaps=[src.tickets(src.joint(races[ix]["cars"],p[off[ix]:off[ix+1]])) for ix in idx]
    all_models={"line":(old,known,cols)};results={}; stage_candidates=[];ledger=[];diagnostics=[]
    dates=np.array([races[ix]["date"] for ix in idx]); stages=desc.stage.to_numpy()
    combined=[]
    for bet in src.BET:
        print("train direct market",bet,flush=True)
        # Each target is the actual combination hit, not products of independent rider rates.
        mats=[]; labels=[];keys=[]; offsets=[0]
        for r in races:
            x,w,kk,yy=combo_features(r,bet);mats.append(x);labels.append(yy);keys.append(kk);offsets.append(offsets[-1]+len(yy))
        X=np.concatenate(mats);Y=np.concatenate(labels);del mats,labels
        mask=np.repeat(train_race,np.diff(offsets))
        pred={}; quality={}
        for m,width in (("direct",w),("direct_stage",X.shape[1])):
            model=HistGradientBoostingClassifier(max_iter=85,max_leaf_nodes=15,min_samples_leaf=100,l2_regularization=10,random_state=42,early_stopping=False)
            model.fit(X[mask,:width],Y[mask]); pp=model.predict_proba(X[:,:width])[:,1]
            pred[m]=pp;all_models[bet+"_"+m]=(model,width)
            mt=np.repeat(phases=="test",np.diff(offsets))
            quality[m]=dict(brier=float(brier_score_loss(Y[mt],pp[mt])),logloss=float(log_loss(Y[mt],np.clip(pp[mt],1e-9,1-1e-9),labels=[0,1])))
        acts=[];ai={};outcomes={};ticket_cache={}
        for i,ix in enumerate(idx):
            r=races[ix];maps={"line":oldmaps[i][bet]}
            for m,pp in pred.items():maps[m]=dict(zip(keys[ix],pp[offsets[ix]:offsets[ix+1]]))
            for m,mp in maps.items():
                for z,k,tickets in options(mp,r,bet):
                    a=(m,z,k)
                    if a not in ai:ai[a]=len(acts);acts.append(a)
                    j=ai[a];outcomes[i,j]=sum(r["paid"][bet].get(t,0) for t in tickets)
                    if te[i]:ticket_cache[i,j]=tickets
            if bet=="ワイド":
                f=sorted(r["features"],key=lambda x:(-x["rate"],x["car"]))
                t=[tuple(sorted((f[2]["car"],f[j]["car"]))) for j in (0,1)]
                a=("reference","rank3_axis",2)
                if a not in ai:ai[a]=len(acts);acts.append(a)
                j=ai[a];outcomes[i,j]=sum(r["paid"][bet].get(q,0) for q in t)
                if te[i]:ticket_cache[i,j]=t
        if bet=="3連単":assert ("line","rank",8) in ai
        pay=np.full((n,len(acts)),np.nan,dtype=np.float32)
        for (i,j),v in outcomes.items():pay[i,j]=v
        k=np.array([a[2] for a in acts],float);reward=pay/(100*k)-1
        del outcomes,X,Y,pred,keys
        def assess(pick,mask):
            ii=np.flatnonzero(mask&(pick>=0));jj=pick[ii]
            stake=float((100*k[jj]).sum());gross=float(pay[ii,jj].sum());flow=pay[ii,jj]-100*k[jj]
            cum=np.r_[0,np.cumsum(flow)]; hit=int((pay[ii,jj]>0).sum())
            return dict(eligible=int(mask.sum()),selected=len(ii),hits=hit,stake_yen=stake,payout_yen=gross,profit_yen=gross-stake,roi_pct=100*gross/stake if stake else None,hit_rate_pct=100*hit/len(ii) if len(ii) else None,max_drawdown_yen=float(np.max(np.maximum.accumulate(cum)-cum)),unit_net=float(reward[ii,jj].sum()),profit_without_largest_payout=gross-stake-float(max(pay[ii,jj],default=0)))
        def fixed(j):
            return np.where(np.isfinite(pay[:,j]),j,-1)
        # Fit contextual action values in policy period only, with shared coefficients across stages.
        cols=list(desc.columns);D,known=src.matrix(desc,cols,tr)
        med=np.nan_to_num(np.nanmedian(D[tr],axis=0));D=np.where(np.isfinite(D),D,med)
        scaler=StandardScaler().fit(D[tr]);D=scaler.transform(D)
        values=np.full_like(reward,-np.inf);reg={}
        for j in range(len(acts)):
            mask=tr&np.isfinite(reward[:,j])
            if mask.sum()<60:continue
            model=Ridge(alpha=100).fit(D[mask],reward[mask,j]);values[:,j]=model.predict(D);reg[j]=model
        values[~np.isfinite(reward)]=-np.inf
        all_models[bet+"_action"]=(acts,reg,scaler,known,med,cols)
        best=np.argmax(values,axis=1);v=values[np.arange(n),best]
        def adaptive(t):return np.where(np.isfinite(v)&(v>t),best,-1)
        results[bet]={"quality":quality,"action_count":len(acts),"stages":{}}
        for s in STAGES:
            sm=stages==s;T=tr&sm;V=va&sm;E=te&sm
            if not (T|V|E).any():continue
            # Per-stage shrinkage uses the pooled prior, not test observations.
            R=reward[T];cnt=np.isfinite(R).sum(axis=0)
            pooled=np.divide(np.nansum(reward[tr],axis=0),np.maximum(np.isfinite(reward[tr]).sum(axis=0),1))
            mean=np.divide(np.nansum(R,axis=0)+20*pooled,cnt+20)
            std=np.nan_to_num(np.nanstd(R,axis=0)) if T.any() else np.zeros(len(acts))
            score=mean-0.5*std/np.sqrt(np.maximum(cnt,1))
            score[cnt<max(8,int(T.sum()*.75))]=-np.inf
            js=[int(j) for j in np.argsort(-score)[:4] if np.isfinite(score[j])]
            candidates=[("fixed",acts[j],fixed(j)) for j in js]
            # A pooled model provides candidates for stages where local sample counts are low.
            candidates.extend(("context",float(t),adaptive(t)) for t in (0.,.1,.25,.5,1.))
            if bet=="3連単" and s=="選抜":
                j=ai[("line","rank",8)];candidates.append(("round1_reference",acts[j],fixed(j)))
            candidates.append(("abstain",None,np.full(n,-1,dtype=int)))
            evals=[]
            for mode,params,pick in candidates:
                a,b,c=assess(pick,T),assess(pick,V),assess(pick,E)
                # Report every candidate; no test data used to choose.
                evals.append((mode,params,pick,a,b,c))
            # Discovery candidate: validation improvement over no purchase, with a minimum count.
            valid=[q for q in evals if q[4]["selected"]>=8 and q[4]["unit_net"]>0]
            chosen=max(valid,key=lambda q:q[4]["unit_net"]) if valid else evals[-1]
            robust=[q for q in valid if q[4]["selected"]>=15 and q[4]["profit_without_largest_payout"]>0 and q[3]["unit_net"]>0]
            stable=max(robust,key=lambda q:q[4]["unit_net"]) if robust else evals[-1]
            def serialize(q):
                mode,params,pick,a,b,c=q
                return dict(mode=mode,params=params,policy=a,validation=b,test=c,monthly={m:assess(pick,E&np.char.startswith(dates,m)) for m in sorted(set(d[:7] for d in dates[E]))})
            results[bet]["stages"][s]=dict(discovery=serialize(chosen),robust=serialize(stable),candidates=[serialize(q) for q in evals])
            for label,q in (("discovery",chosen),("robust",stable)):
                pick=q[2]; stage_candidates.append(dict(stage=s,bet=bet,kind=label,**serialize(q)))
                if label=="robust" and q[0]!="abstain":combined.append((s,bet,q[4]["unit_net"],pick.copy(),pay.copy(),k.copy(),acts.copy(),ticket_cache.copy()))
                for i in np.flatnonzero(E):
                    j=int(pick[i]);a=acts[j] if j>=0 else ("skip","",0)
                    ledger.append(dict(stage=s,bet=bet,kind=label,race_id=races[idx[i]]["id"],date=dates[i],model=a[0],structure=a[1],points=a[2],tickets=json.dumps(ticket_cache.get((i,j),[])),payout_yen=float(pay[i,j]) if j>=0 else 0))
            for j,a in enumerate(acts):
                for phase,m in (("policy",T),("validation",V),("test",E)):
                    if m.any():diagnostics.append(dict(stage=s,bet=bet,phase=phase,model=a[0],structure=a[1],points=a[2],**assess(fixed(j),m)))
            print("stage-market",s,bet,json.dumps({"discovery":serialize(chosen),"robust":serialize(stable)},ensure_ascii=False),flush=True)
    # Select at most one robust market per stage on validation, never by test.
    portfolio=[]
    for s in STAGES:
        eligible=[q for q in combined if q[0]==s]
        if not eligible:continue
        _,bet,_,pick,pay,k,acts,tickets=max(eligible,key=lambda q:q[2])
        for i in np.flatnonzero(te&(stages==s)&(pick>=0)):
            j=int(pick[i]);portfolio.append(dict(date=dates[i],race_id=races[idx[i]]["id"],stage=s,bet=bet,points=int(k[j]),stake_yen=float(100*k[j]),payout_yen=float(pay[i,j]),tickets=json.dumps(tickets.get((i,j),[]))))
    pd.DataFrame(ledger).to_csv(OUT/"test_ledger.csv",index=False)
    pd.DataFrame(diagnostics).to_csv(OUT/"all_stage_market_actions.csv",index=False)
    pd.DataFrame(portfolio,columns=["date","race_id","stage","bet","points","stake_yen","payout_yen","tickets"]).to_csv(OUT/"robust_portfolio.csv",index=False)
    joblib.dump(all_models,OUT/"research_models.joblib")
    report=dict(audit=audit,results=results,portfolio=portfolio,limitations=["Frozen round-1 rate proxy, not verified against live LaboQ.", "2025 history left-truncated; 2026 G3 through June.", "Generic source labels remain unspecified instead of guessing first or second qualifier.", "Historical holdout reused from round 1; no fresh generalization evidence.", "No pre-deadline odds; payouts only settlement labels.", "Discovery candidates are exploratory, not validated profitability."])
    (OUT/"summary.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
    print("COMPLETE",len(races),len(stage_candidates),"market-stage result rows; portfolio races",len(portfolio),flush=True)
if __name__=="__main__":main()
