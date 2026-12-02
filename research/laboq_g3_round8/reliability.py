"""Round 8: race/action-level hit reliability, not retrospective ROI selection.
Base position models reproduce round 5 unchanged. All 2026 H1 is reused research.
No current odds exist in these archives; calibrated hit probability is not expected profit.
"""
import json, math, itertools, hashlib
from pathlib import Path
from collections import defaultdict
import numpy as np
import pandas as pd
import joblib
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.impute import SimpleImputer
from sklearn.pipeline import make_pipeline
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import log_loss, brier_score_loss, roc_auc_score

OUT=Path("g3_round8_output"); OUT.mkdir(exist_ok=True)
EPS=1e-6
CATEGORICAL=["stage","track","field"]
MARKETS=("2車単","2車複","ワイド","3連複","3連単")
def split(d):
    if d<"2025-07-01": return "fit"
    if d<"2025-10-01": return "tune"
    if d<"2026-01-01": return "calibrate"
    if d<"2026-04-01": return "test_q1"
    return "test_q2"
def clip(x):return np.clip(np.asarray(x,dtype=float),EPS,1-EPS)
def logit(x):
    x=clip(x);return np.log(x/(1-x))
def canonical(ts,ordered):
    return tuple(sorted(tuple(map(int,t)) if ordered else tuple(sorted(map(int,t))) for t in ts))
def arrstats(v):
    a=np.asarray(v,dtype=float);a=a[np.isfinite(a)]
    return (float(a.mean()),float(a.std()),float(a.min()),float(a.max())) if len(a) else (np.nan,)*4
def coverage(mp,bet,ts,wide_cache):
    if bet!="ワイド": return float(sum(mp[bet].get(t,0.) for t in ts))
    # Wide outcomes overlap: exact union over unordered podiums, not sum of ticket probabilities.
    if ts not in wide_cache:
        triples=wide_cache["triples"]
        chosen=set(ts)
        wide_cache[ts]=np.array([any(tuple(p) in chosen for p in itertools.combinations(t,2)) for t in triples],dtype=bool)
    return float(sum(mp["3連複"].get(t,0.) for t,ok in zip(wide_cache["triples"],wide_cache[ts]) if ok))
def race_context(r):
    f=r["features"];d={"stage":r["stage"],"track":str(f[0]["track"]),"field":str(len(f))}
    for k in ("score","rate","rate_count","b_count","s_count","nige_count","makuri_count","sashi_count","mark_count","age","line_size"):
        for tag,v in zip(("mean","std","min","max"),arrstats([x.get(k,np.nan) for x in f])):d[k+"_"+tag]=v
    for k in ("line_count","race_no","meeting_day"):d[k]=float(f[0].get(k,np.nan))
    return d
def action_context(r,ts):
    f={int(x["car"]):x for x in r["features"]}
    use=[c for t in ts for c in t]; counts=np.array([use.count(c) for c in sorted(set(use))],float)
    d=dict(points=len(ts),unique_riders=len(counts),max_rider_share=float(counts.max()/counts.sum()),rider_entropy=float(-np.sum((counts/counts.sum())*np.log(counts/counts.sum()))))
    for k in ("score","rate","rate_rank","b_count","s_count","line_position","line_size","score_rank"):
        for tag,v in zip(("mean","std","min","max"),arrstats([f[c].get(k,np.nan) for c in use])):d["action_"+k+"_"+tag]=v
    groups=r.get("line_groups",{})
    pairs=[(a,b) for t in ts for a,b in itertools.combinations(t,2)]
    d["same_line_fraction"]=float(np.mean([groups.get(a,-1)==groups.get(b,-2) for a,b in pairs]))
    return d
def build_market(bet,races,idx,allmaps,option,src):
    rows=[];ordered=src.BET[bet][1]
    models=sorted(allmaps[0])
    for i,ix in enumerate(idx):
        r=races[ix]; maps=allmaps[i]
        # A ticket set proposed by several models is one observation.
        choices=defaultdict(set)
        for m in models:
            for structure,k,t in option(bet,maps[m][bet],r):
                ts=canonical(t,ordered)
                if len(ts)!=k or len(set(ts))!=k:raise ValueError("duplicate or invalid combination")
                choices[ts].add((m,structure))
        context=race_context(r);wide_cache={"triples":sorted(next(iter(maps.values()))["3連複"])}
        # Every raw joint distribution must normalize before calibration.
        for m in models:
            if not np.isclose(sum(maps[m]["3連複"].values()),1.,atol=1e-5):raise ValueError("joint probability not normalized")
        for ts,origins in choices.items():
            probs=np.array([coverage(maps[m],bet,ts,wide_cache) for m in models])
            if np.any(probs< -1e-8) or np.any(probs>1+1e-7):raise ValueError("invalid probability")
            d=dict(context);d.update(action_context(r,ts))
            d.update(raw_mean=float(probs.mean()),raw_std=float(probs.std()),raw_min=float(probs.min()),raw_max=float(probs.max()),origin_count=len({m for m,z in origins}))
            for m,p in zip(models,probs):
                d["prob_"+m]=float(p);d["origin_"+m]=int(any(a==m for a,z in origins))
            d["origin_structure_count"]=len({z for m,z in origins})
            # Settlement appears only in labels, never in the feature table.
            pay=sum(float(r["paid"][bet].get(t,0)) for t in ts)
            d.update(race_id=r["id"],date=r["date"],split=split(r["date"]),tickets=json.dumps(ts,separators=(",",":")),hit=int(pay>0),payout=pay)
            rows.append(d)
    d=pd.DataFrame(rows)
    assert not d.duplicated(["race_id","tickets"]).any()
    assert d.groupby("race_id").split.nunique().max()==1
    return d
def weights(d):
    w=1./d.groupby("race_id").race_id.transform("size").to_numpy(float)
    return w/w.mean()
def calibration_fit(p,y,w):
    if len(np.unique(y))!=2: raise ValueError("calibration requires both classes")
    return LogisticRegression(C=1.,max_iter=500).fit(logit(p).reshape(-1,1),y,sample_weight=w)
def calibrated(model,p):return clip(model.predict_proba(logit(p).reshape(-1,1))[:,1])
def reliability(p,y,w):
    p=clip(p); y=np.asarray(y);w=np.asarray(w)
    bins=np.minimum((p*10).astype(int),9); groups=[]; ece=0.
    for b in range(10):
        m=bins==b
        if not m.any():continue
        a=float(np.average(p[m],weights=w[m]));h=float(np.average(y[m],weights=w[m]));share=float(w[m].sum()/w.sum())
        ece+=share*abs(a-h);groups.append(dict(bin=b,count=int(m.sum()),predicted=a,observed=h,weight=share))
    return dict(logloss=float(log_loss(y,p,labels=[0,1],sample_weight=w)),brier=float(brier_score_loss(y,p,sample_weight=w)),auc=float(roc_auc_score(y,p,sample_weight=w)) if len(np.unique(y))==2 else None,ece=float(ece),bins=groups)
def model_set(cols):
    nums=[c for c in cols if c not in CATEGORICAL]
    def transformer(scale):
        numeric=make_pipeline(SimpleImputer(strategy="median",keep_empty_features=True),StandardScaler()) if scale else SimpleImputer(strategy="median",keep_empty_features=True)
        return ColumnTransformer([("num",numeric,nums),("cat",OneHotEncoder(handle_unknown="ignore",sparse_output=False),CATEGORICAL)],remainder="drop")
    # Fit three predeclared model classes, choose by strictly later log-loss.
    return {
      "logistic":make_pipeline(transformer(True),LogisticRegression(C=.2,max_iter=500)),
      "hist_shallow":make_pipeline(transformer(False),HistGradientBoostingClassifier(max_iter=100,max_leaf_nodes=15,min_samples_leaf=100,l2_regularization=10,early_stopping=False,random_state=42)),
      "hist_interactions":make_pipeline(transformer(False),HistGradientBoostingClassifier(max_iter=150,max_leaf_nodes=31,min_samples_leaf=100,l2_regularization=15,early_stopping=False,random_state=42))}
def paired_ci(d,p,q):
    # Race-level averages, then resample entire dates. This does not mistake action rows for independent races.
    y=d.hit.to_numpy(float);p=clip(p);q=clip(q)
    loss=lambda a:-(y*np.log(a)+(1-y)*np.log1p(-a))
    t=pd.DataFrame({"date":d.date.to_numpy(),"race_id":d.race_id.to_numpy(),"delta":loss(p)-loss(q)})
    a=t.groupby(["date","race_id"]).delta.mean().groupby("date").agg(["sum","count"]).to_numpy()
    if len(a)<2:return None
    rng=np.random.default_rng(20261203);z=a[rng.integers(0,len(a),(2000,len(a)))].sum(axis=1);s=z[:,0]/z[:,1]
    return dict(delta=float(a[:,0].sum()/a[:,1].sum()),p025=float(np.quantile(s,.025)),p975=float(np.quantile(s,.975)),days=len(a))
def same_count_diagnostic(d,p,q):
    # Equal point counts on identical races: compare hit-ranking only.
    # No profitability policy, thresholds or monetary optimization is fitted.
    z=d[["date","race_id","stage","points","tickets","hit","payout"]].copy();z["learned"]=p;z["raw"]=q
    ans=[]
    for k,g in z.groupby("points"):
        vals={}
        for name in ("learned","raw"):
            t=g.sort_values([name,"tickets"],ascending=[False,True]).drop_duplicates("race_id")
            vals[name]=dict(races=len(t),hits=int(t.hit.sum()),hit_rate=float(t.hit.mean()),historical_roi_diagnostic=float(t.payout.sum()/(100*k*len(t))*100))
        assert vals["learned"]["races"]==vals["raw"]["races"]
        ans.append(dict(points=int(k),**vals))
    return ans
def run_market(bet,d):
    banned={"race_id","date","split","tickets","hit","payout"}
    cols=[c for c in d if c not in banned];assert not banned.intersection(cols)
    parts={s:d[d.split==s].copy() for s in ("fit","tune","calibrate","test_q1","test_q2")}
    counts={s:dict(races=int(x.race_id.nunique()),rows=len(x),dates=int(x.date.nunique())) for s,x in parts.items()}
    assert min(v["races"] for v in counts.values())>=200,counts
    for a,b in zip(parts,list(parts)[1:]):
        assert parts[a].date.max()<parts[b].date.min()
        assert not set(parts[a].race_id)&set(parts[b].race_id)
    fit,tune,cal=parts["fit"],parts["tune"],parts["calibrate"]
    # Baseline is raw consensus; a one-dimensional logistic mapping is a legitimate competing model.
    simple=calibration_fit(fit.raw_mean,fit.hit,weights(fit))
    tune_predictions={"scalar":calibrated(simple,tune.raw_mean),"raw":clip(tune.raw_mean)}
    fitted=model_set(cols)
    for name,m in fitted.items():
        m.fit(fit[cols],fit.hit,**{m.steps[-1][0]+"__sample_weight":weights(fit)})
        tune_predictions[name]=clip(m.predict_proba(tune[cols])[:,1])
    scores={k:reliability(v,tune.hit,weights(tune)) for k,v in tune_predictions.items()}
    chosen=min(scores,key=lambda k:(scores[k]["logloss"],k))
    # Keep fit/tune fixed. Calibration is trained only on Oct-Dec 2025.
    def predict(x):
        if chosen=="raw":return clip(x.raw_mean)
        if chosen=="scalar":return calibrated(simple,x.raw_mean)
        return clip(fitted[chosen].predict_proba(x[cols])[:,1])
    calibrator=calibration_fit(predict(cal),cal.hit,weights(cal))
    baseline_cal=calibration_fit(cal.raw_mean,cal.hit,weights(cal))
    tests={}
    for name in ("test_q1","test_q2"):
        x=parts[name]; w=weights(x); p=calibrated(calibrator,predict(x)); q=calibrated(baseline_cal,x.raw_mean)
        per_stage={}
        for stage in sorted(x.stage.unique()):
            mask=x.stage.eq(stage).to_numpy()
            if int(x.loc[mask,"race_id"].nunique())<10:continue
            per_stage[stage]=dict(races=int(x.loc[mask,"race_id"].nunique()),learned=reliability(p[mask],x.hit.to_numpy()[mask],weights(x.loc[mask])),raw_calibrated=reliability(q[mask],x.hit.to_numpy()[mask],weights(x.loc[mask])))
        tests[name]=dict(learned=reliability(p,x.hit,w),raw_calibrated=reliability(q,x.hit,w),raw=reliability(x.raw_mean,x.hit,w),paired_logloss_ci=paired_ci(x,p,q),same_points=same_count_diagnostic(x,p,q),by_stage=per_stage)
        pd.DataFrame(dict(race_id=x.race_id,date=x.date,stage=x.stage,points=x.points,tickets=x.tickets,hit=x.hit,payout=x.payout,raw=x.raw_mean,calibrated_baseline=q,learned=p)).to_csv(OUT/f"{bet}_{name}_predictions.csv.gz",index=False,compression="gzip")
    joblib.dump(dict(chosen=chosen,cols=cols,scalar=simple,model=fitted.get(chosen),calibrator=calibrator,baseline=baseline_cal),OUT/f"{bet}_reliability.joblib")
    report=dict(counts=counts,chosen=chosen,tune={k:{a:v[a] for a in ("logloss","brier","auc","ece")} for k,v in scores.items()},tests=tests)
    print("MARKET_RESULT",bet,json.dumps(dict(chosen=chosen,counts=counts,tune=report["tune"],test={k:{a:{b:v[a][b] for b in ("logloss","brier","auc","ece")} for a in ("learned","raw_calibrated","raw")} | {"paired_logloss_ci":v["paired_logloss_ci"]} for k,v in tests.items()}),ensure_ascii=False),flush=True)
    return report
def run(races,idx,allmaps,option,src,models,accuracy):
    report={"status":"research_only","base_model_accuracy":accuracy,"markets":{},"limitations":["Round 5 base models deterministically reproduced, not changed; live parity not certified.","2026 H1 has been previously inspected; no untouched forward evaluation.","No timestamped pre-race odds; expected monetary return cannot be inferred from hit calibration.","2025 retrospective cards not independently timestamp certified.","Rows weighted per race, date-block CIs; no independent action-row assumption.","No profitability optimization or final betting policy adopted."]}
    for bet in MARKETS:
        d=build_market(bet,races,idx,allmaps,option,src)
        report["markets"][bet]=run_market(bet,d)
        (OUT/"summary.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
        del d
    joblib.dump(models,OUT/"reproduced_position_models.joblib")
    print("COMPLETE",len(report["markets"]),flush=True)
