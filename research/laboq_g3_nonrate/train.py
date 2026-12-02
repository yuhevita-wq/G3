"""Independent G3 feature-ablation experiment, no proprietary top3 history required."""
import sys,os,json,itertools,re,sqlite3,hashlib,gzip,shutil,urllib.request
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np
import pandas as pd
import joblib
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import log_loss,brier_score_loss
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
sys.path.insert(0,os.environ["RUNNER_TEMP"])
import contextual_schema as src
OUT=Path("g3_nonrate_output");OUT.mkdir(exist_ok=True)
CACHE=OUT/"cache";CACHE.mkdir(exist_ok=True)
src.OUT=OUT;src.CACHE=CACHE
PIN="a589d9597f93e1f8e47ae891303a7b2d8daa1fd5"
def fetch(grade,year):
    assert grade=="G3"
    name=f"g3_{year}.sqlite.gz";dest=CACHE/name
    url=f"https://raw.githubusercontent.com/yuhevita-wq/G3/{PIN}/data/ready/{name}"
    with urllib.request.urlopen(url,timeout=180) as f,dest.open("wb") as w:shutil.copyfileobj(f,w)
    path=dest.with_suffix("")
    with gzip.open(dest,"rb") as f,path.open("wb") as w:shutil.copyfileobj(f,w)
    return path,dict(repo=grade,year=year,commit=PIN,sha256=hashlib.sha256(dest.read_bytes()).hexdigest())
src.fetch=fetch
def stage(raw):
    s=src.norm(raw)
    for pattern,label in [("初日特選|初特選|初特","初日特選"),("一次予選|1次予選|一予","一次予選"),("二次予選|2次予選|二予","二次予選"),("準決勝|準決","準決勝"),("決勝","決勝"),("特別優秀|特秀|優秀","特秀"),("特選","特選"),("選抜","選抜"),("一般","一般"),("予選","予選（詳細不明）")]:
        if re.search(pattern,s):return label
    return "その他"
src.stage=stage;src.KS=(1,2,3,4,5,6,8,10,12)
def phase(d):
    return "train" if d<"2024-01-01" else "policy" if d<"2025-01-01" else "validation" if d<"2026-01-01" else "test"
def enrich(races):
    groups={}
    for y in range(2022,2027):
        with sqlite3.connect(CACHE/f"g3_{y}.sqlite") as db:
            for rid,raw in db.execute("SELECT race_id,predicted_line_formation FROM races"):
                groups[str(rid)]={int(c):i for i,part in enumerate(src.norm(raw).split("/")) for c in re.findall(r"\d+",part)}
    for r in races:
        f=r["features"];g=groups.get(r["id"],{})
        scores=np.array([v["score"] for v in f]);score_order=np.argsort(-scores,kind="stable")
        r["line_groups"]=g
        for i,v in enumerate(f):
            own=g.get(v["car"],-1); peers=[j for j,z in enumerate(f) if own>=0 and g.get(z["car"],-2)==own]
            rival=[j for j in range(len(f)) if j not in peers]
            v["score_rank"]=int(np.flatnonzero(score_order==i)[0])+1
            v["score_std"]=float(scores.std());v["field_score_gap"]=float(scores[score_order[0]]-scores[score_order[1]])
            for k in ("b_count","s_count","nige_count","makuri_count","sashi_count","mark_count"):
                vals=np.array([z[k] for z in f],float)
                v[k+"_relative"]=v[k]-np.nanmean(vals) if np.isfinite(vals).any() else np.nan
            v["teammate_max"]=max([scores[j] for j in peers if j!=i],default=np.nan)
            v["rival_max"]=max([scores[j] for j in rival],default=np.nan) if peers else np.nan
            v["same_line_topscore"]=float(score_order[0] in peers) if peers else np.nan
            v["meeting_day"]=int(r["id"][10:12]) if re.fullmatch(r"\d{16}",r["id"]) else np.nan
    return races
def main():
    races=enrich([r for r in src.load() if not re.search("A級|チャレンジ|ガールズ|女子",r["exact_type"]) and all(v["rider_class"] in ("SS","S1","S2") for v in r["features"])])
    phases=np.array([phase(r["date"]) for r in races]); counts=Counter(phases)
    assert set(counts)=={"train","policy","validation","test"} and min(counts.values())>=500,counts
    df=pd.DataFrame([f for r in races for f in r["features"]]);offset=np.r_[0,np.cumsum([len(r["cars"]) for r in races])]
    rr=np.repeat(np.arange(len(races)),np.diff(offset));trider=phases[rr]=="train"
    y=np.array([r["podium"].index(c) if c in r["podium"] else 3 for r in races for c in r["cars"]])
    score=["score","score_rank","score_gap","score_center","score_std","field_score_gap","car","field","rider_class"]
    tactics=["age","term","gear","style","s_count","b_count","nige_count","makuri_count","sashi_count","mark_count"]+[k+"_relative" for k in ("b_count","s_count","nige_count","makuri_count","sashi_count","mark_count")]
    line=list(src.LINE)+["teammate_max","rival_max","same_line_topscore"]
    context=["stage","exact_type","race_no","meeting_day","track"]
    public=["first_count","second_count","third_count","outside_count","win_rate","top2_rate","top3_rate"]
    modes={"score":score,"tactics":score+tactics,"line":score+tactics+line,"context":score+tactics+line+context,"published_form":score+tactics+line+context+public}
    predictions={};models={};accuracy={}
    for m,cols in modes.items():
        X,known=src.matrix(df,cols,trider)
        model=HistGradientBoostingClassifier(max_iter=110,max_leaf_nodes=23,min_samples_leaf=80,l2_regularization=10,random_state=42,early_stopping=False).fit(X[trider],y[trider])
        p=np.clip(model.predict_proba(X),1e-9,1);p/=p.sum(axis=1,keepdims=True)
        predictions[m]=p;models[m]=(model,known,cols)
        accuracy[m]={}
        for s in ("policy","validation","test"):
            mask=phases[rr]==s
            accuracy[m][s]=dict(position_logloss=float(log_loss(y[mask],p[mask],labels=[0,1,2,3])),top3_brier=float(brier_score_loss(y[mask]<3,p[mask,:3].sum(axis=1))))
        print("FEATURE_ABLATION",m,json.dumps(accuracy[m]),flush=True)
    audit=dict(total=len(races),splits=dict(counts),stage_counts={s:dict(Counter(r["stage"] for r,p in zip(races,phases) if p==s)) for s in counts},years=dict(Counter(r["date"][:4] for r in races)),independent_top3_used=False,holdout_reused=True)
    print("AUDIT",json.dumps(audit,ensure_ascii=False),flush=True)
    (OUT/"nonrate_audit.json").write_text(json.dumps(audit,ensure_ascii=False,indent=2))
    idx=np.flatnonzero(phases!="train");n=len(idx);es=phases[idx]
    tr=es=="policy";va=es=="validation";te=es=="test"
    dates=np.array([races[ix]["date"] for ix in idx]);stages=np.array([races[ix]["stage"] for ix in idx])
    desc=[]; allmaps=[]
    for i,ix in enumerate(idx):
        r=races[ix];f=r["features"]
        d=dict(stage=r["stage"],field=len(f),score_std=f[0]["score_std"],score_gap=f[0]["field_score_gap"],line_count=f[0]["line_count"],race_no=f[0]["race_no"],meeting_day=f[0]["meeting_day"])
        maps={}
        for m,p in predictions.items():
            pp=p[offset[ix]:offset[ix+1]]
            maps[m]=src.tickets(src.joint(r["cars"],pp))
            d[m+"_win_max"]=float(pp[:,0].max())
            d[m+"_top3_max"]=float(pp[:,:3].sum(axis=1).max())
        allmaps.append(maps);desc.append(d)
    D=pd.DataFrame(desc)
    def option(bet,mp,r):
        width,ordered=src.BET[bet]
        ranking=sorted(mp,key=lambda t:(-mp[t],t))
        axis=defaultdict(float)
        for t,p in mp.items():
            for c in (t[:1] if ordered else t):axis[c]+=p
        a=max(axis,key=lambda c:(axis[c],-c))
        seqs={"rank":ranking,"axis":[t for t in ranking if (t[0]==a if ordered else a in t)]}
        if ordered:seqs["axis_both"]=[t for t in ranking if a in t[:2]]
        if bet=="3連複":
            pair=defaultdict(float)
            for t,p in mp.items():
                for q in itertools.combinations(t,2):pair[q]+=p
            ab=max(pair,key=lambda t:(pair[t],tuple(-v for v in t)))
            seqs["two_axis"]=[t for t in ranking if set(ab)<=set(t)]
        for z,seq in seqs.items():
            for k in src.KS:
                if len(seq)>=k:yield z,k,seq[:k]
    results={};ledger=[];diagnostics=[];portfolio=[];reg_models={}
    for bet in src.BET:
        acts=[];ai={};gross={};tickets={}
        for i,ix in enumerate(idx):
            for m,mp in allmaps[i].items():
                for z,k,t in option(bet,mp[bet],races[ix]):
                    a=(m,z,k)
                    if a not in ai:ai[a]=len(acts);acts.append(a)
                    j=ai[a];gross[i,j]=sum(races[ix]["paid"][bet].get(q,0) for q in t)
                    if te[i]:tickets[i,j]=t
        pay=np.full((n,len(acts)),np.nan,dtype=np.float32)
        for (i,j),v in gross.items():pay[i,j]=v
        k=np.array([a[2] for a in acts],float); reward=pay/(100*k)-1
        def assess(pick,mask):
            ii=np.flatnonzero(mask&(pick>=0));jj=pick[ii]
            stake=float((100*k[jj]).sum());ret=float(pay[ii,jj].sum())
            flow=pay[ii,jj]-100*k[jj];c=np.r_[0,np.cumsum(flow)];hits=int((pay[ii,jj]>0).sum())
            return dict(eligible=int(mask.sum()),selected=len(ii),hits=hits,stake_yen=stake,payout_yen=ret,profit_yen=ret-stake,roi_pct=100*ret/stake if stake else None,hit_rate_pct=100*hits/len(ii) if len(ii) else None,max_drawdown_yen=float(np.max(np.maximum.accumulate(c)-c)),profit_without_largest_payout=ret-stake-float(max(pay[ii,jj],default=0)))
        def fixed(j):return np.where(np.isfinite(pay[:,j]),j,-1)
        # Two distinct paths: no published rate/count features, and published form as comparator.
        results[bet]={}
        for scope in ("no_rates","published_form_allowed"):
            allowed=np.array([scope!="no_rates" or a[0]!="published_form" for a in acts])
            cols=[c for c in D if scope!="no_rates" or not c.startswith("published_form_")]
            x,known=src.matrix(D,cols,tr);med=np.nan_to_num(np.nanmedian(x[tr],axis=0));x=np.where(np.isfinite(x),x,med)
            scaler=StandardScaler().fit(x[tr]);x=scaler.transform(x)
            values=np.full_like(reward,-np.inf);reg={}
            for j in np.flatnonzero(allowed):
                mask=tr&np.isfinite(reward[:,j])
                if mask.sum()<100:continue
                model=Ridge(alpha=100).fit(x[mask],reward[mask,j]);values[:,j]=model.predict(x);reg[int(j)]=model
            values[~np.isfinite(reward)]=-np.inf;best=np.argmax(values,axis=1);v=values[np.arange(n),best]
            def adaptive(t):return np.where(np.isfinite(v)&(v>t),best,-1)
            reg_models[bet+"_"+scope]=(acts,reg,scaler,known,med,cols)
            results[bet][scope]={}
            for s in sorted(set(stages)):
                sm=stages==s;T=tr&sm;V=va&sm;E=te&sm
                R=reward[T];cnt=np.isfinite(R).sum(axis=0)
                pool=np.divide(np.nansum(reward[tr],axis=0),np.maximum(np.isfinite(reward[tr]).sum(axis=0),1))
                mu=(np.nansum(R,axis=0)+30*pool)/(cnt+30)
                sd=np.nan_to_num(np.nanstd(R,axis=0)) if T.any() else np.zeros(len(acts))
                val=mu-0.5*sd/np.sqrt(np.maximum(cnt,1));val[(cnt<max(12,int(T.sum()*.75)))|~allowed]=-np.inf
                js=[int(j) for j in np.argsort(-val)[:5] if np.isfinite(val[j])]
                cand=[("fixed",acts[j],fixed(j)) for j in js]+[("adaptive",t,adaptive(t)) for t in (0.,.1,.25,.5,1.)]+[("abstain",None,np.full(n,-1,dtype=int))]
                evaluated=[(mode,params,pick,assess(pick,T),assess(pick,V),assess(pick,E)) for mode,params,pick in cand]
                valid=[q for q in evaluated if min(q[3]["selected"],q[4]["selected"])>=12 and min(q[3]["profit_yen"],q[4]["profit_yen"])>0]
                strict=[q for q in valid if min(q[3]["profit_without_largest_payout"],q[4]["profit_without_largest_payout"])>0]
                choose=lambda pool:max(pool,key=lambda q:q[4]["profit_yen"]) if pool else evaluated[-1]
                def serialize(q):
                    return dict(mode=q[0],params=q[1],policy=q[3],validation=q[4],test=q[5],monthly={m:assess(q[2],E&np.char.startswith(dates,m)) for m in sorted(set(d[:7] for d in dates[E]))})
                found=choose(valid);stable=choose(strict)
                results[bet][scope][s]=dict(discovery=serialize(found),strict=serialize(stable),candidates=[serialize(q) for q in evaluated])
                print("STAGE_MARKET",bet,scope,s,json.dumps({"discovery":serialize(found),"strict":serialize(stable)},ensure_ascii=False),flush=True)
                for tag,q in (("discovery",found),("strict",stable)):
                    for i in np.flatnonzero(E):
                        j=int(q[2][i]);a=acts[j] if j>=0 else ("skip","",0)
                        ledger.append(dict(scope=scope,kind=tag,stage=s,bet=bet,date=dates[i],race_id=races[idx[i]]["id"],model=a[0],structure=a[1],points=a[2],tickets=json.dumps(tickets.get((i,j),[])),payout_yen=float(pay[i,j]) if j>=0 else 0))
                for j in np.flatnonzero(allowed):
                    for label,mask in (("policy",T),("validation",V),("test",E)):
                        if mask.any():diagnostics.append(dict(scope=scope,stage=s,bet=bet,phase=label,model=acts[j][0],structure=acts[j][1],points=acts[j][2],**assess(fixed(j),mask)))
    pd.DataFrame(ledger).to_csv(OUT/"test_ledger.csv",index=False)
    pd.DataFrame(diagnostics).to_csv(OUT/"all_action_metrics.csv",index=False)
    joblib.dump(dict(position=models,action=reg_models),OUT/"research_models.joblib")
    (OUT/"summary.json").write_text(json.dumps(dict(audit=audit,accuracy=accuracy,results=results,limitations=["No independent top3 feature or history requirement; published form is separate comparator.","2022-2026 H1 G3 archives; only standard settled S-class races with all five payouts accepted.","Retrospective cards not timestamp-certified; no timed odds.","2026 H1 reused historical holdout; not new future evidence.","Ticket probabilities are conditional approximation from position models, not independently calibrated joint probabilities."]),ensure_ascii=False,indent=2,allow_nan=False))
    print("COMPLETE",len(races),flush=True)
if __name__=="__main__":main()
