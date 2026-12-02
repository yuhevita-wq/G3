"""G3-only retrospective ML. No production changes. Rate proxy, not live parity."""
import sys, os, gzip, csv, json, hashlib, shutil, urllib.request, re, itertools
from pathlib import Path
from collections import defaultdict, Counter
from datetime import date
import numpy as np
import pandas as pd
import joblib
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import Ridge
from sklearn.metrics import log_loss, brier_score_loss
from sklearn.preprocessing import StandardScaler

OUT=Path("g3_specialist_output"); OUT.mkdir(exist_ok=True)
CACHE=OUT/"cache"; CACHE.mkdir(exist_ok=True)
# Reuse independently verified schema adapter, not its trained models or decisions.
sys.path.insert(0,os.environ["RUNNER_TEMP"])
import contextual_schema as src
src.OUT=OUT; src.CACHE=CACHE
G3="a589d9597f93e1f8e47ae891303a7b2d8daa1fd5"
HISTORY="c0f043625ca6ee51bad9d9fd261661762ad1d2ac"
def fetch(url,dest):
    if not dest.exists():
        with urllib.request.urlopen(url,timeout=180) as f,dest.with_suffix(".partial").open("wb") as w: shutil.copyfileobj(f,w)
        dest.with_suffix(".partial").replace(dest)
    return hashlib.sha256(dest.read_bytes()).hexdigest()
def g3_fetch(grade,year):
    assert grade=="G3"
    name=f"g3_{year}.sqlite.gz"; dest=CACHE/name
    sha=fetch(f"https://raw.githubusercontent.com/yuhevita-wq/G3/{G3}/data/ready/{name}",dest)
    path=dest.with_suffix("")
    with gzip.open(dest,"rb") as f,path.open("wb") as w:shutil.copyfileobj(f,w)
    return path,dict(repo="G3",year=year,commit=G3,sha256=sha)
src.fetch=g3_fetch
def load_rates(races):
    want={r["id"]:r for r in races}
    hist=defaultdict(list); output={}; cov=Counter(); sources=[]
    records=[]
    for y in (2025,2026):
        p=CACHE/f"rider{y}.csv.gz"
        sha=fetch(f"https://raw.githubusercontent.com/yuhevita-wq/keirin-market-analysis-/{HISTORY}/data/rider_condition_2025_202610_full/rider_races_{y}.csv.gz",p)
        sources.append(dict(year=y,sha256=sha,commit=HISTORY))
        with gzip.open(p,"rt",encoding="utf-8-sig") as f:records.extend(csv.DictReader(f))
    records.sort(key=lambda r:(r["race_date"],r["race_id"],int(r["car_no"])))
    for ds,gr in itertools.groupby(records,key=lambda r:r["race_date"]):
        day=date.fromisoformat(ds).toordinal(); gr=list(gr)
        for row in gr:
            rid=str(row["race_id"])
            if rid not in want or want[rid]["date"]!=ds:continue
            c=int(row["car_no"]); key=row["provisional_player_key"]; cls=row["class"]
            if not key or cls not in ("SS","S1","S2"):continue
            h=[v for v in hist[key] if day-365<=v[0]<day and v[2] in ("SS","S1","S2")]
            exact=[v for v in h if v[2]==cls]
            # Same exact class preferred; fallback only within S class, never A.
            selected=exact if len(exact)>=10 else h
            n=len(selected); hits=sum(v[1] in (1,2,3) for v in selected)
            rate=(hits+20*3/len(want[rid]["cars"]))/(n+20)
            output[(rid,c)]=(rate,n,int(len(exact)>=10))
        # Whole day is appended AFTER all its features are calculated.
        seen=set()
        for row in gr:
            key=row["provisional_player_key"]; cls=row["class"]
            ident=(row["race_id"],row["car_no"])
            if ident in seen:continue
            seen.add(ident)
            if key and cls in ("SS","S1","S2") and row["result_status"]=="full_result" and row["finish_label"]!="欠":
                try: pos=int(row["finish_position"] or 0)
                except ValueError:continue
                hist[key].append((day,pos,cls))
    eligible=[]
    for r in races:
        cov["source_races"]+=1
        if r["date"]<"2025-04-01":cov["warmup"]+=1;continue
        vals=[output.get((r["id"],c)) for c in r["cars"]]
        if any(v is None or v[1]==0 for v in vals):cov["rate_missing"]+=1;continue
        if any(not np.isfinite(f["line_position"]) for f in r["features"]):cov["line_missing"]+=1;continue
        rates=np.array([v[0] for v in vals]); rank=np.argsort(np.argsort(-rates,kind="stable"),kind="stable")+1
        for i,f in enumerate(r["features"]):
            f.update(rate=float(rates[i]),rate_rank=int(rank[i]),rate_count=vals[i][1],exact_class=vals[i][2],rate_gap=float(rates[i]-rates.max()),rate_std=float(rates.std()),rate_mean=float(rates.mean()))
        r["stage"]=src.stage(r["exact_type"])
        eligible.append(r);cov["eligible"]+=1
    return eligible,dict(cov),sources
def phase(d):
    return "train" if d<"2025-10-01" else "policy" if d<"2026-01-01" else "validation" if d<"2026-04-01" else "test"
def main():
    races,cov,hist_sources=load_rates(src.load())
    assert all(r["grade"]=="G3" and r["cl"]=="S" for r in races)
    phases=np.array([phase(r["date"]) for r in races]); counts=Counter(phases)
    audit=dict(coverage=cov,history_sources=hist_sources,split_counts=dict(counts),stage_counts={s:dict(Counter(r["stage"] for r,p in zip(races,phases) if p==s)) for s in counts},date_range=[races[0]["date"],races[-1]["date"]],rate_status="proxy_not_live_parity",lookback_2025="left_truncated_before_2025-01-01")
    (OUT/"rate_audit.json").write_text(json.dumps(audit,ensure_ascii=False,indent=2))
    print("coverage",json.dumps(audit,ensure_ascii=False),flush=True)
    assert set(counts)=={"train","policy","validation","test"} and min(counts.values())>=100,counts
    df=pd.DataFrame([f for r in races for f in r["features"]]); offsets=np.r_[0,np.cumsum([len(r["cars"]) for r in races])]
    rr=np.repeat(np.arange(len(races)),np.diff(offsets)); train=phases[rr]=="train"
    y=np.array([r["podium"].index(c) if c in r["podium"] else 3 for r in races for c in r["cars"]])
    rate=["rate","rate_rank","rate_count","exact_class","rate_gap","rate_std","rate_mean","field"]
    line=rate+list(src.LINE)+["score_gap","score_center","style","rider_class"]
    modes={"published_rate":["top3_rate","field"],"independent_rate":rate,"line":line,"stage":line+["stage","exact_type","race_no"]}
    predictions={}; models={}; accuracy={}
    for m,cols in modes.items():
        X,known=src.matrix(df,cols,train)
        model=HistGradientBoostingClassifier(max_iter=100,max_leaf_nodes=15,min_samples_leaf=40,l2_regularization=8,random_state=42,early_stopping=False)
        model.fit(X[train],y[train]); p=np.clip(model.predict_proba(X),1e-9,1);p/=p.sum(axis=1,keepdims=True)
        models[m]=(model,known,cols);predictions[m]=p
        accuracy[m]={}
        for s in ("policy","validation","test"):
            mask=phases[rr]==s
            accuracy[m][s]=dict(position_logloss=float(log_loss(y[mask],p[mask],labels=[0,1,2,3])),top3_brier=float(brier_score_loss(y[mask]<3,p[mask,:3].sum(axis=1))))
        print("fit",m,accuracy[m],flush=True)
    joblib.dump(models,OUT/"position_models.joblib")
    idx=np.flatnonzero(phases!="train"); n=len(idx)
    # Candidate actions are learned on policy data; no stage-specific betting rule is assigned by hand.
    acts=[(m,b,z,k) for m in modes for b in src.BET for z in ("rank","axis","two_axis","axis_both_orders") if (z!="two_axis" or b=="3連複") and (z!="axis_both_orders" or src.BET[b][1]) for k in src.KS]
    acts.append(("reference","ワイド","rank3_axis",2))
    ai={a:j for j,a in enumerate(acts)}; A=len(acts)
    pay=np.full((n,A),np.nan,dtype=np.float32); tsave={}; desc=[]
    for i,ix in enumerate(idx):
        r=races[ix]; f=r["features"]; rs=np.array([v["rate"] for v in f]); order=np.argsort(-rs,kind="stable")
        d=dict(stage=r["stage"],exact_type=r["exact_type"],field=len(rs),race_no=f[0]["race_no"],rate_std=rs.std(),rate_gap=rs[order[0]]-rs[order[1]],rank23_gap=rs[order[1]]-rs[order[2]],line_count=f[0]["line_count"],line_max=max(v["line_size"] for v in f),score_std=np.std([v["score"] for v in f]))
        for m,p0 in predictions.items():
            p=p0[offsets[ix]:offsets[ix+1]]
            maps=src.tickets(src.joint(r["cars"],p))
            d[m+"_top3_max"]=float(p[:,:3].sum(axis=1).max())
            d[m+"_trio_max"]=max(maps["3連複"].values())
            for (b,z,k),tickets in src.options(maps):
                j=ai[(m,b,z,k)]; pay[i,j]=sum(r["paid"][b].get(t,0) for t in tickets)
                # Save only test-race candidate tickets for ledger reproduction.
                if phases[ix]=="test":tsave[i,j]=tickets
        tickets=[tuple(sorted((r["cars"][order[2]],r["cars"][order[k]]))) for k in (0,1)]
        pay[i,-1]=sum(r["paid"]["ワイド"].get(t,0) for t in tickets)
        if phases[ix]=="test":tsave[i,A-1]=tickets
        desc.append(d)
    D=pd.DataFrame(desc); es=phases[idx]; tr=es=="policy";va=es=="validation";te=es=="test"
    k=np.array([a[3] for a in acts],float); reward=pay/(100*k)-1
    def assess(pick,mask):
        ii=np.flatnonzero(mask&(pick>=0)); jj=pick[ii]
        stake=float((100*k[jj]).sum()); gross=float(pay[ii,jj].sum());flow=pay[ii,jj]-100*k[jj]
        cum=np.r_[0,np.cumsum(flow)]
        return dict(eligible=int(mask.sum()),selected=len(ii),hits=int((pay[ii,jj]>0).sum()),stake_yen=stake,payout_yen=gross,profit_yen=gross-stake,roi_pct=100*gross/stake if stake else None,hit_rate_pct=100*float((pay[ii,jj]>0).mean()) if len(ii) else None,max_drawdown_yen=float(np.max(np.maximum.accumulate(cum)-cum)),unit_net=float(reward[ii,jj].sum()),profit_without_largest_payout=gross-stake-float(max(pay[ii,jj],default=0)))
    def by_stage(pick,mask):
        return {s:assess(pick,mask&D.stage.eq(s).to_numpy()) for s in sorted(D.loc[mask,"stage"].unique())}
    def month_stats(pick):
        dates=np.array([races[ix]["date"][:7] for ix in idx])
        return {m:assess(pick,te&(dates==m)) for m in sorted(set(dates[te]))}
    base_cols=["field","rate_std","rate_gap","rank23_gap","line_count","line_max","score_std"]+[m+s for m in ("independent_rate","line") for s in ("_top3_max","_trio_max")]
    report=dict(audit=audit,accuracy=accuracy,policies={},limitations=["Rate formula is approximate, not certified live LaboQ parity.","2025 history is left-truncated; 2026 G3 data through June only.","No timed odds inputs; official payouts used only as labels.","Retrospective cards are not timestamp-certified.","Previously examined historical test data, not a pristine future trial."])
    decisions=[]; policy_models={}
    def record(name,pick,extra):
        report["policies"][name]=dict(**extra,validation=assess(pick,va),test=assess(pick,te),test_by_stage=by_stage(pick,te),test_monthly=month_stats(pick))
        for i in np.flatnonzero(te):
            r=races[idx[i]]; j=int(pick[i]); a=acts[j] if j>=0 else ("skip","","",0)
            decisions.append(dict(policy=name,race_id=r["id"],date=r["date"],stage=r["stage"],model=a[0],bet=a[1],structure=a[2],points=a[3],tickets=json.dumps(tsave.get((i,j),[])),payout_yen=float(pay[i,j]) if j>=0 else 0))
    record("original_rank3_proxy",np.full(n,A-1),{})
    record("no_purchase",np.full(n,-1),{})
    for scope,cols in (("no_stage",base_cols),("stage_context",base_cols+["stage","exact_type","race_no","stage_top3_max","stage_trio_max"])):
        X,known=src.matrix(D,cols,tr); med=np.nan_to_num(np.nanmedian(X[tr],axis=0)); X=np.where(np.isfinite(X),X,med)
        scaler=StandardScaler().fit(X[tr]); X=scaler.transform(X)
        values=np.full_like(reward,-np.inf); fitted={}
        for j,a in enumerate(acts):
            if scope=="no_stage" and a[0]=="stage":continue
            mask=tr&np.isfinite(reward[:,j])
            if mask.sum()<60:continue
            model=Ridge(alpha=100).fit(X[mask],reward[mask,j]);values[:,j]=model.predict(X);fitted[j]=model
        values[~np.isfinite(reward)]=-np.inf
        best=np.argmax(values,axis=1);v=values[np.arange(n),best]
        def choose(t):return np.where(np.isfinite(v)&(v>t),best,-1)
        grid=[0,.05,.1,.2,.35,.5,1,float("inf")]
        t=max(grid,key=lambda t:assess(choose(t),va)["unit_net"])
        record(scope,choose(t),dict(threshold=t if np.isfinite(t) else "never"))
        policy_models[scope]=(fitted,scaler,known,med,cols)
    # Stage-only action selection: each stage's action chosen only from policy data, then
    # validation determines whether its observed edge is positive. Unseen stages abstain.
    stage_pick=np.full(n,-1,dtype=int);stage_rules={}
    for s in sorted(D.stage.unique()):
        mask=D.stage.eq(s).to_numpy(); sample=tr&mask
        if sample.sum()<30:continue
        r=reward[sample];cnt=np.isfinite(r).sum(axis=0)
        mu=np.divide(np.nansum(r,axis=0),np.maximum(cnt,1))
        mu[cnt<max(30,int(sample.sum()*.8))]=-np.inf
        j=int(np.argmax(mu))
        if not np.isfinite(mu[j]) or mu[j]<=0:continue
        candidate=np.where(np.isfinite(pay[:,j]),j,-1)
        if assess(candidate,va&mask)["unit_net"]<=0:continue
        stage_pick[mask]=candidate[mask];stage_rules[s]=acts[j]
    record("stage_specialists",stage_pick,dict(rules=stage_rules))
    report["selected_on_validation"]=max(report["policies"],key=lambda s:report["policies"][s]["validation"]["unit_net"])
    joblib.dump((acts,policy_models,stage_rules),OUT/"policy_models.joblib")
    pd.DataFrame(decisions).to_csv(OUT/"test_ledger.csv",index=False)
    # All action performance by race type: diagnostic only, never used to choose on test.
    details=[]
    for s in sorted(D.stage.unique()):
        mask=D.stage.eq(s).to_numpy()
        for j,a in enumerate(acts):
            pick=np.where(np.isfinite(pay[:,j]),j,-1)
            for label,pm in (("policy",tr),("validation",va),("test",te)):
                if (mask&pm).any():details.append(dict(stage=s,phase=label,model=a[0],bet=a[1],structure=a[2],points=a[3],**assess(pick,mask&pm)))
    pd.DataFrame(details).to_csv(OUT/"stage_action_diagnostics.csv",index=False)
    (OUT/"summary.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
    print(json.dumps({k:v["test"] for k,v in report["policies"].items()},ensure_ascii=False),flush=True)
if __name__=="__main__":main()
