"""Round 6: frozen candidate inventory and regularized meta-selection.
No new base-model fitting; compare actual stored out-of-time predictions.
2026 H1 is reused, not a pristine holdout. Round 1/2 only have Q2.
"""
import json, math, hashlib, re, itertools, sqlite3, gzip, shutil, urllib.request
from pathlib import Path
from collections import defaultdict
import pandas as pd
import numpy as np
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
OUT=Path("g3_final_output");OUT.mkdir(exist_ok=True)
ROOT=Path("prior_results")
RUNS={1:46884788287,2:46896317942,3:46903264526,4:46904779740,5:46921699498}
ARTS={1:15605197206,2:15610864621,3:15618180474,4:15616967256,5:15626923290}
BET={"2車単":(2,True),"2車複":(2,False),"ワイド":(2,False),"3連複":(3,False),"3連単":(3,True)}
def norm_stage(s):
    for pattern,label in [("初日特選|初特","初日特選"),("一次予選|一予","一次予選"),("二次予選|二予","二次予選"),("準決勝","準決勝"),("決勝","決勝"),("特別優秀|特秀","特秀"),("特選","特選"),("選抜","選抜"),("一般","一般"),("予選","予選（詳細不明）")]:
        if re.search(pattern,s):return label
    return s
def assess(d):
    d=d.sort_values(["date","race_id","bet"])
    stake=float(d.stake.sum());ret=float(d.payout.sum())
    flow=(d.payout-d.stake).to_numpy(float);curve=np.r_[0,np.cumsum(flow)]
    races=d.groupby("race_id").agg(stake=("stake","sum"),payout=("payout","sum"))
    active=races[races.stake>0];hits=int((active.payout>0).sum())
    return dict(selected=len(active),hits=hits,stake_yen=stake,payout_yen=ret,profit_yen=ret-stake,roi_pct=100*ret/stake if stake else None,hit_rate_pct=100*hits/len(active) if len(active) else None,max_drawdown_yen=float(np.max(np.maximum.accumulate(curve)-curve)),profit_without_largest_payout=ret-stake-float(active.payout.max() if len(active) else 0))
def canon(t,bet):
    t=tuple(map(int,t));n,ordered=BET[bet]
    assert len(t)==n and len(set(t))==n and all(1<=v<=9 for v in t)
    return t if ordered else tuple(sorted(t))
def settle():
    p=OUT/"g3_2026.sqlite.gz"
    url="https://raw.githubusercontent.com/yuhevita-wq/G3/a589d9597f93e1f8e47ae891303a7b2d8daa1fd5/data/ready/g3_2026.sqlite.gz"
    with urllib.request.urlopen(url,timeout=180) as f,p.open("wb") as w:shutil.copyfileobj(f,w)
    raw=p.read_bytes()
    digest=hashlib.sha256(raw).hexdigest()
    # Verify the exact Git blob recorded for the pinned source commit.
    blob=hashlib.sha1(f"blob {len(raw)}\0".encode("ascii")+raw).hexdigest()
    expected_blob="20e85f10254cd285d175a6ade1773e4e0dd29b99"
    if blob!=expected_blob or len(raw)!=17777105:
        raise RuntimeError(f"Source integrity mismatch: git_blob={blob} bytes={len(raw)} sha256={digest}")
    (OUT/"source_integrity.json").write_text(json.dumps(dict(commit="a589d9597f93e1f8e47ae891303a7b2d8daa1fd5",git_blob=blob,sha256=digest,bytes=len(raw)),indent=2))
    print("SOURCE_INTEGRITY",blob,digest,len(raw),flush=True)
    db=p.with_suffix("")
    with gzip.open(p,"rb") as f,db.open("wb") as w:shutil.copyfileobj(f,w)
    payout=defaultdict(dict);stage={};dates={}
    with sqlite3.connect(db) as con:
        for rid,d,s in con.execute("SELECT race_id,race_date,race_type FROM races"):
            stage[str(rid)]=norm_stage(str(s));dates[str(rid)]=str(d)
        for rid,b,c,v,status in con.execute("SELECT race_id,ticket_type,combination,payout_yen,status FROM payouts"):
            if b not in BET or str(status).lower()!="paid":continue
            t=canon(re.findall(r"\d+",str(c)),b)
            payout[str(rid),b][t]=float(v)
    return payout,stage,dates
def make_candidate(round,scope,kind,stage,bet,q,ledger,policy=None):
    d=ledger.copy()
    d=d[d.stage==stage]
    if bet:d=d[d.bet==bet]
    if d.empty:return None
    assert not d.race_id.duplicated().any(),(round,scope,kind,stage,bet)
    d["stake"]=d.points*100.;d["payout"]=d.payout_yen.astype(float)
    return dict(id=f"R{round}|{scope}|{kind}|{stage}|{bet}",round=round,scope=scope,kind=kind,stage=stage,bet=bet,mode=q.get("mode","fixed"),params=q.get("params"),policy=policy or q.get("policy"),validation=q.get("validation"),ledger=d)
def main():
    pay,stages,dates=settle()
    ledgers={};summaries={};audit={}
    for r in RUNS:
        p=ROOT/f"r{r}"
        d=pd.read_csv(p/"test_ledger.csv",dtype={"race_id":str,"date":str},keep_default_na=False)
        s=json.loads((p/"summary.json").read_text())
        # Canonical settlement independently checks each frozen ticket, including exact unordered semantics.
        errors=[]
        for row in d.itertuples(index=False):
            rid=row.race_id
            if rid not in dates or dates[rid]!=row.date:errors.append([rid,"date"]);continue
            if int(row.points)==0:
                if float(row.payout_yen)!=0:errors.append([rid,"skip paid"])
                continue
            ts=[canon(t,row.bet) for t in json.loads(row.tickets)]
            if len(ts)!=int(row.points) or len(ts)!=len(set(ts)):errors.append([rid,"points"]);continue
            if (rid,row.bet) not in pay:errors.append([rid,"missing payout"]);continue
            actual=sum(pay[rid,row.bet].get(t,0) for t in ts)
            if actual!=float(row.payout_yen):errors.append([rid,"settlement",actual,row.payout_yen])
        if errors:raise RuntimeError(json.dumps(dict(round=r,errors=errors[:20]),ensure_ascii=False))
        # Keep original stage for model selection; use canonical stage for matched cohort reporting.
        d["canonical_stage"]=d.race_id.map(stages)
        ledgers[r]=d;summaries[r]=s
        audit[r]=dict(rows=len(d),races=int(d.race_id.nunique()),min_date=d.date.min(),max_date=d.date.max(),settlement_mismatches=0,run=RUNS[r],artifact=ARTS[r])
    print("AUDIT",json.dumps(audit,ensure_ascii=False),flush=True)
    common=set.intersection(*(set(d.race_id) for d in ledgers.values()))
    common={rid for rid in common if "2026-04-01"<=dates[rid]<="2026-06-30"}
    assert len(common)>=400,len(common)
    half=set.intersection(*(set(ledgers[r].race_id) for r in (3,4,5)))
    assert len(half)>=850,len(half)
    candidates=[]
    # Preserve original round-1 specialists including selection policy, no re-fitting.
    d=ledgers[1];p=summaries[1]["policies"]["stage_specialists"]
    diag=pd.read_csv(ROOT/"r1"/"stage_action_diagnostics.csv")
    for stage,rule in p["rules"].items():
        model,bet,structure,points=rule
        z=diag[(diag.stage==stage)&(diag.phase=="policy")&(diag.model==model)&(diag.bet==bet)&(diag.structure==structure)&(diag.points==points)]
        policy=z.iloc[0].to_dict() if len(z)==1 else None
        q=dict(mode="fixed",params=rule,validation=p["validation"] if len(p["rules"])==1 else None)
        c=make_candidate(1,"stage_specialists","discovery",stage,bet,q,d[d.policy=="stage_specialists"],policy)
        if c:candidates.append(c)
    for r in (2,3,4,5):
        for bet,scope_data in summaries[r]["results"].items():
            scopes={"main":scope_data["stages"]} if r in (2,3) else scope_data
            for scope,st in scopes.items():
                for stage,pair in st.items():
                    for kind in ("discovery","robust" if r in (2,3) else "strict"):
                        q=pair[kind]
                        if q["mode"]=="abstain":continue
                        d=ledgers[r];d=d[d.kind==kind]
                        if r>=4:d=d[d.scope==scope]
                        c=make_candidate(r,scope,kind,stage,bet,q,d)
                        if c:candidates.append(c)
    # Deduplicate exact discovery/strict rule identities within same fitted artifact.
    unique={}
    for c in candidates:
        k=(c["round"],c["scope"],c["stage"],c["bet"],c["mode"],json.dumps(c["params"],sort_keys=True))
        if k not in unique or c["kind"] in ("strict","robust"):unique[k]=c
    candidates=list(unique.values())
    # A small regularized meta-model learns how policy-period risk and sample size
    # predict subsequent validation-period return. No 2026 Q2 outcomes enter its fit.
    # R1/2 validation overlaps Q1 of 2026; therefore H1 is NOT used for cross-round selection.
    def feats(m):
        s=max(float(m["stake_yen"]),1);n=max(float(m["selected"]),1)
        return [math.log1p(n),float(m["profit_yen"])/s,float(m["profit_without_largest_payout"])/s,float(m["max_drawdown_yen"])/s,float(m["hits"])/n]
    train=[c for c in candidates if c["policy"] and c["validation"] and min(c["policy"]["selected"],c["validation"]["selected"])>=8]
    # Candidate lists themselves were validation-filtered by earlier rounds; this is exploratory meta fitting, not unbiased CV.
    # Fit leave-one-round-out for each candidate's reliability score.
    scores={}
    for r in RUNS:
        fit=[c for c in train if c["round"]!=r]
        if len(fit)<10:raise RuntimeError("insufficient meta training")
        X=np.array([feats(c["policy"]) for c in fit]);y=np.array([np.clip(c["validation"]["profit_yen"]/max(c["validation"]["stake_yen"],1),-1,3) for c in fit])
        model=make_pipeline(StandardScaler(),Ridge(alpha=30.)).fit(X,y)
        for c in train:
            if c["round"]==r:scores[c["id"]]=float(model.predict([feats(c["policy"])])[0])
    inventory=[]
    for c in candidates:
        info={k:v for k,v in c.items() if k!="ledger"}
        q=c["validation"];p=c["policy"];score=scores.get(c["id"])
        eligible=bool(p and q and min(p["selected"],q["selected"])>=12 and min(p["profit_yen"],q["profit_yen"])>0)
        strict=bool(eligible and min(p["profit_without_largest_payout"],q["profit_without_largest_payout"])>0)
        # Penalize small samples and concentrated payouts with pre-Q2 metrics only.
        risk=None
        if eligible and score is not None:
            risk=min(p["profit_yen"]/p["stake_yen"],q["profit_yen"]/q["stake_yen"],score)-.5/math.sqrt(min(p["selected"],q["selected"]))
        info.update(meta_score=score,selection_score=risk,eligible=eligible,strict=strict)
        info["common_q2"]=assess(c["ledger"][c["ledger"].race_id.isin(common)])
        info["matched_h1"]=assess(c["ledger"][c["ledger"].race_id.isin(half)]) if c["round"]>=3 else None
        inventory.append(info)
    # One frozen rule per stage; no test outcome used for selection; keep less restrictive and strict comparisons.
    byid={c["id"]:c for c in candidates}
    portfolios={};rows=[]
    for name,strict_only in (("meta_exploratory",False),("meta_strict",True)):
        pool=[q for q in inventory if q["eligible"] and (not strict_only or q["strict"]) and q["selection_score"] is not None and q["selection_score"]>0]
        pick={}
        for q in pool:
            s=q["stage"]
            if s not in pick or (q["selection_score"],q["id"])>(pick[s]["selection_score"],pick[s]["id"]):pick[s]=q
        led=[]
        for q in pick.values():
            c=byid[q["id"]];d=c["ledger"];d=d[d.race_id.isin(common)&(d.points>0)].copy()
            d["candidate_id"]=q["id"];d["portfolio"]=name;led.append(d)
        d=pd.concat(led,ignore_index=True) if led else pd.DataFrame(columns=["date","race_id","bet","stake","payout"])
        # Canonical race stages may differ for old generic qualifiers: do not double count.
        assert not d.race_id.duplicated().any(),name
        m=assess(d)
        m["eligible"]=len(common);m["rules"]=[{k:q[k] for k in ("id","round","stage","bet","scope","kind","mode","params","selection_score")} for q in pick.values()]
        m["monthly"]={month:assess(d[d.date.str.startswith(month)]) for month in ("2026-04","2026-05","2026-06")}
        portfolios[name]=m;rows.append(d)
        print("FINAL_PORTFOLIO",name,json.dumps(m,ensure_ascii=False),flush=True)
    # Report candidate-level results without promoting based on reused Q2.
    for q in inventory:
        print("CANDIDATE",q["id"],json.dumps({k:q[k] for k in ("eligible","strict","selection_score","common_q2","matched_h1")},ensure_ascii=False),flush=True)
    pd.concat(rows,ignore_index=True).to_csv(OUT/"portfolio_ledger.csv",index=False)
    pd.DataFrame([dict(id=q["id"],round=q["round"],stage=q["stage"],bet=q["bet"],scope=q["scope"],kind=q["kind"],eligible=q["eligible"],strict=q["strict"],selection_score=q["selection_score"],**{f"q2_{k}":v for k,v in q["common_q2"].items()}) for q in inventory]).to_csv(OUT/"candidate_inventory.csv",index=False)
    report=dict(audit=audit,common_q2_races=len(common),matched_h1_races=len(half),candidates=inventory,portfolios=portfolios,limitations=["No verified July onward G3 complete archive; no fresh holdout.","All 2026 H1 results were exposed in prior research; Q2 comparison is retrospective.","Meta-model fitted to previously screened candidate summaries, hence selection bias remains; no claim of unbiased future performance.","Base models frozen; independent top3 is proxy not live parity.","No timed odds; settlement only.","Only pre-Q2 metrics used in meta selection."])
    (OUT/"summary.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
    (OUT/"handoff.json").write_text(json.dumps(dict(status="research_only",runs=RUNS,artifacts=ARTS,selected_rules={k:v["rules"] for k,v in portfolios.items()},limitations=report["limitations"]),ensure_ascii=False,indent=2))
    print("COMPLETE",len(candidates),len(common),len(half),flush=True)
if __name__=="__main__":main()
