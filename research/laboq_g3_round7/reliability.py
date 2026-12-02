"""Round 7: retrospective chronological reliability learning on frozen ledgers.
No refitting of rider models, no changes to original selection rules.
All H1 dates have already been inspected in earlier research: NOT a fresh holdout.
"""
import json, math, hashlib
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline

ROOT=Path("prior_results")
OUT=Path("g3_reliability_output"); OUT.mkdir(exist_ok=True)
MONTHS=[f"2026-{i:02d}" for i in range(1,7)]
BASELINE_ALPHA=100.0
def metrics(d):
    if d.empty: return dict(races=0,hits=0,stake=0,payout=0,profit=0,roi=None,hit_rate=None,drawdown=0,profit_without_largest=0)
    a=d.groupby(["date","race_id"],as_index=False)[["stake","payout"]].sum().sort_values(["date","race_id"])
    a=a[a.stake>0]; s=float(a.stake.sum()); p=float(a.payout.sum())
    c=np.r_[0,np.cumsum(a.payout-a.stake)]; n=len(a); h=int((a.payout>0).sum())
    return dict(races=n,hits=h,stake=s,payout=p,profit=p-s,roi=100*p/s if s else None,hit_rate=100*h/n if n else None,drawdown=float(np.max(np.maximum.accumulate(c)-c)),profit_without_largest=p-s-float(a.payout.max() if n else 0))
def fingerprint(d):
    # Identical historical predictions are one observation, not multiple votes.
    rows=[]
    for x in d.sort_values(["date","race_id"]).itertuples(index=False):
        tickets=json.loads(x.tickets)
        if x.bet in ("2車複","3連複","ワイド"): tickets=[sorted(t) for t in tickets]
        rows.append([x.race_id,x.bet,sorted(tickets)])
    return hashlib.sha256(json.dumps(rows,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
def load():
    report=json.loads((ROOT/"r6"/"summary.json").read_text())
    if any(v["settlement_mismatches"]!=0 for v in report["audit"].values()): raise ValueError("prior audit failed")
    frames={r:pd.read_csv(ROOT/f"r{r}"/"test_ledger.csv",dtype={"race_id":str,"date":str},keep_default_na=False) for r in range(1,6)}
    common=set.intersection(*(set(d.race_id) for d in frames.values()))
    common={rid for rid in common if rid in set(frames[1].loc[frames[1].date>="2026-04-01","race_id"])}
    half=set.intersection(*(set(frames[r].race_id) for r in (3,4,5)))
    assert len(common)==report["common_q2_races"] and len(half)==report["matched_h1_races"]
    cs={}
    for q in report["candidates"]:
        r=q["round"]; d=frames[r]
        d=d[(d.stage==q["stage"]) & (d.bet==q["bet"])]
        if r==1: d=d[d.policy=="stage_specialists"]
        else:
            d=d[d.kind==q["kind"]]
            if r>=4: d=d[d.scope==q["scope"]]
        d=d.copy()
        assert not d.race_id.duplicated().any(),q["id"]
        d["stake"]=d.points.astype(float)*100; d["payout"]=d.payout_yen.astype(float)
        # Reconcile exact frozen candidate totals with round 6; do not use them in fit.
        m=metrics(d[d.race_id.isin(common)]); old=q["common_q2"]
        for new,key in [("races","selected"),("hits","hits"),("stake","stake_yen"),("payout","payout_yen")]:
            assert abs(m[new]-old[key])<1e-7,(q["id"],new,m[new],old[key])
        d=d[d.race_id.isin(common if r<3 else half)].copy()
        d["month"]=d.date.str[:7]
        cs[q["id"]]=(q,d)
    assert len(cs)==len(report["candidates"])>=150
    return cs, common, half

def features(d):
    active=d[d.stake>0]
    if len(active)<8 or active.month.nunique()<2: return None
    m=metrics(active); s=m["stake"]; n=m["races"]
    month=active.groupby("month")[["stake","payout"]].sum()
    returns=(month.payout/month.stake-1).clip(-1,2)
    # Limit outlier effect on features, but keep exact settlement in reporting.
    raw=m["profit"]/s
    conservative=m["profit_without_largest"]/s
    x=[math.log1p(n),float(np.clip(raw,-1,2)),float(np.clip(conservative,-1,2)),
       float(returns.mean()),float(returns.std(ddof=0)),float(returns.min()),float((returns>0).mean()),
       m["hits"]/n, float(m["drawdown"]/s),float(active.payout.max()/max(m["payout"],1)),
       float(active.stake.mean()/100),float(active.month.nunique())]
    return x
def snapshots(cs,month):
    out=[]; seen=set()
    for cid,(q,d) in sorted(cs.items()):
        past=d[d.month<month]
        x=features(past)
        if x is None: continue
        key=(q["stage"],q["bet"],fingerprint(past))
        if key in seen: continue
        seen.add(key)
        out.append(dict(id=cid,stage=q["stage"],bet=q["bet"],x=x,past_months=int(past.month.nunique()),past=metrics(past)))
    return out
def target(d,month):
    m=metrics(d[d.month==month])
    if m["races"]==0: return None
    return m
def predict_fold(cs,month,train):
    # Rows from the same month and stage/market share races: give each group equal total weight.
    counts={}
    for z in train: counts[z["group"]]=counts.get(z["group"],0)+1
    weights=np.array([1/counts[z["group"]] for z in train]); weights*=len(weights)/weights.sum()
    model=make_pipeline(StandardScaler(),Ridge(alpha=BASELINE_ALPHA))
    model.fit(np.array([z["x"] for z in train]),np.array([z["y"] for z in train]),ridge__sample_weight=weights)
    snap=snapshots(cs,month)
    for z in snap:
        z["learned"]=float(model.predict([z["x"]])[0])
        z["baseline"]=float(np.clip(z["past"]["profit_without_largest"]/max(z["past"]["stake"],1),-1,2))
        z["realized"]=target(cs[z["id"]][1],month)
    return snap
def choose(snap,score):
    # No obligation to select a rule; separate markets may coexist. One candidate per stage/market.
    pick={}
    for z in snap:
        if z[score]<=0: continue
        k=(z["stage"],z["bet"])
        if k not in pick or (z[score],z["id"])>(pick[k][score],pick[k]["id"]):pick[k]=z
    return list(pick.values())
def portfolio(cs,chosen,month,method):
    rows=[]
    for z in chosen:
        d=cs[z["id"]][1]; d=d[(d.month==month)&(d.stake>0)].copy()
        d["candidate_id"]=z["id"];d["selection_score"]=z[method];d["method"]=method;rows.append(d)
    if not rows: return pd.DataFrame(columns=["date","race_id","bet","stake","payout","candidate_id","selection_score","method"])
    d=pd.concat(rows,ignore_index=True).sort_values(["selection_score","candidate_id"],ascending=[False,True])
    # If differently named stages overlap, count a race/market only once. Distinct markets may coexist.
    return d.drop_duplicates(["race_id","bet"])
def uncertainty(d):
    # Day-block resampling preserves within-day cross-market dependence.
    # Descriptive uncertainty only; no prospective guarantee.
    if d.empty:return None
    a=d.groupby("date")[["stake","payout"]].sum().to_numpy()
    if len(a)<2:return None
    rng=np.random.default_rng(20261203); sims=[]
    for _ in range(2000):
        s,p=a[rng.integers(0,len(a),len(a))].sum(axis=0)
        if s>0:sims.append(100*p/s)
    return dict(days=len(a),roi_p05=float(np.quantile(sims,.05)),roi_p95=float(np.quantile(sims,.95)),fraction_above_100=float(np.mean(np.array(sims)>100)))
def main():
    cs,common,half=load()
    print("INVENTORY",len(cs),"common_q2",len(common),"matched_h1",len(half),flush=True)
    training=[]; fold_results=[]; predictions=[]; ledgers=[]
    for month in MONTHS[2:]:
        snap=snapshots(cs,month)
        if len(training)>=10 and month>="2026-04":
            assert max(z["month"] for z in training)<month
            pred=predict_fold(cs,month,training)
            fold=dict(month=month,train_rows=len(training),train_months=sorted(set(z["month"] for z in training)),unique_candidates=len(pred),methods={})
            eligible=[z for z in pred if z["realized"] is not None]
            for method in ("learned","baseline"):
                pick=choose(pred,method); d=portfolio(cs,pick,month,method); ledgers.append(d)
                fold["methods"][method]=dict(metrics=metrics(d),selected_rules=[z["id"] for z in pick],uncertainty=uncertainty(d))
                if eligible:
                    actual=np.array([np.clip(z["realized"]["profit"]/z["realized"]["stake"],-1,2) for z in eligible]); est=np.array([z[method] for z in eligible])
                    fold["methods"][method]["prediction_mae"]=float(np.mean(abs(actual-est)))
                    fold["methods"][method]["positive_precision"]=float(np.mean(actual[est>0]>0)) if np.any(est>0) else None
            predictions.extend([dict(month=month,**z) for z in pred])
            fold_results.append(fold);print("ROLLING_FOLD",json.dumps(fold,ensure_ascii=False),flush=True)
        # Observe month outcomes only AFTER prediction/selection for that month.
        for z in snap:
            m=target(cs[z["id"]][1],month)
            if m is None:continue
            training.append(dict(month=month,group=(month,z["stage"],z["bet"]),x=z["x"],y=float(np.clip(m["profit"]/m["stake"],-1,2))))
    assert len(fold_results)==3,fold_results
    all_d=pd.concat(ledgers,ignore_index=True)
    aggregate={}
    for method in ("learned","baseline"):
        d=all_d[all_d.method==method]; aggregate[method]=dict(metrics=metrics(d),uncertainty=uncertainty(d))
        print("RELIABILITY_TOTAL",method,json.dumps(aggregate[method],ensure_ascii=False),flush=True)
    all_d.to_csv(OUT/"rolling_ledger.csv",index=False)
    (OUT/"predictions.json").write_text(json.dumps(predictions,ensure_ascii=False,indent=2,allow_nan=False))
    report=dict(status="research_only",candidates=len(cs),common_q2=len(common),matched_h1=len(half),folds=fold_results,aggregate=aggregate,limitations=["2026 H1 previously inspected; all results retrospective, no new untouched data.","Candidate generation already screened historical periods; remaining selection bias.","Candidates with fewer than 8 past purchased races or fewer than 2 past months excluded from that fold only.","Rounds 1/2 have no Jan-Mar ledger; cannot be ranked until two months of evidence are available.","Ridge alpha=100, clipping and eligibility rules predeclared, not tuned on Q2.","No base model refit; no live parity or timed odds validation.","No production adoption based on this run alone."])
    (OUT/"summary.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
    print("COMPLETE",len(fold_results),len(training),flush=True)
if __name__=="__main__":main()
