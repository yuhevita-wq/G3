"""Simple G3 rank-pattern discovery. No probability fit, calibration, or meta-model.
Use unchanged round-1 research rate proxy and direct rank-based tickets.
2026 H1 is reused historical evaluation, not a new holdout."""
import itertools as it
import json
from pathlib import Path
import numpy as np
import pandas as pd
OUT=Path("g3_simple_output");OUT.mkdir(exist_ok=True)
BETS={"2車単":(2,True),"2車複":(2,False),"ワイド":(2,False),"3連複":(3,False),"3連単":(3,True)}
def phase(d):
    return "discovery" if d<"2025-07-01" else "validation" if d<"2026-01-01" else "test"
def canon(t,ordered):return tuple(t) if ordered else tuple(sorted(t))
def patterns(n,bet):
    width,ordered=BETS[bet]; ranks=range(1,n+1)
    pool=list(it.permutations(ranks,width) if ordered else it.combinations(ranks,width))
    out={}
    def add(ts,kind):
        ts=tuple(sorted(set(canon(t,ordered) for t in ts)))
        if ts and ts not in out:out[ts]=kind
    for t in pool:add([t],"one")
    # Fixed anchor (one/two positions), partners are rank combinations, no model scores.
    for positions in it.combinations(range(width),width-1):
        groups={}
        for t in pool:
            if ordered:key=tuple(t[i] for i in positions)
            else:key=tuple(t[i] for i in positions)
            groups.setdefault(key,[]).append(t)
        # For unordered tickets, each subset must be represented even if ranks are not consecutive.
        if not ordered:
            groups={}
            for t in pool:
                for key in it.combinations(t,width-1):groups.setdefault(key,[]).append(t)
        for ts in groups.values():
            for k in (2,3):
                for pair in it.combinations(ts,k):add(pair,"anchor"+str(k))
    if ordered:
        # Explicit forward/reverse 2-ticket patterns with the same riders.
        for t in pool:
            if width==2:add([t,t[::-1]],"reverse2")
            else:
                add([t,(t[1],t[0],t[2])],"reverse2")
                add([t,(t[0],t[2],t[1])],"reverse2")
    return list(out.items())
def metrics(pay,k,mask):
    a=pay[mask];n=len(a);stake=n*k*100;ret=float(a.sum());profit=ret-stake
    curve=np.r_[0,np.cumsum(a-k*100)]
    return dict(races=n,points=k,hits=int((a>0).sum()),hit_rate=100*float((a>0).mean()) if n else None,stake=stake,payout=ret,profit=profit,roi=100*ret/stake if n else None,drawdown=float(np.max(np.maximum.accumulate(curve)-curve)),profit_without_largest=profit-float(a.max() if n else 0))
def key(t):return json.dumps(t,separators=(",",":"))
def run(races):
    assert len(races)>=3000
    rows=[];selected=[];baseline=[];test_ledger=[]
    # Keep race stage and field size explicit. No new probability estimates or feature combinations.
    for n in sorted(set(len(r["cars"]) for r in races)):
        rs=[r for r in races if len(r["cars"])==n]
        if n<5:continue
        dates=np.array([r["date"] for r in rs]);stages=np.array([r["stage"] for r in rs]);phases=np.array([phase(r["date"]) for r in rs])
        rank_cars=[tuple(x["car"] for x in sorted(r["features"],key=lambda x:(-x["rate"],x["car"]))) for r in rs]
        assert all(len(set(cs))==n for cs in rank_cars)
        for bet,(width,ordered) in BETS.items():
            pats=patterns(n,bet)
            universe=list(it.permutations(range(1,n+1),width) if ordered else it.combinations(range(1,n+1),width))
            ix={t:j for j,t in enumerate(universe)}
            table=np.zeros((len(rs),len(universe)),np.float64)
            for i,(r,cs) in enumerate(zip(rs,rank_cars)):
                back={c:j+1 for j,c in enumerate(cs)}
                for t,v in r["paid"][bet].items():
                    rank=canon([back[c] for c in t],ordered)
                    table[i,ix[rank]]=v
            # All patterns remain fixed across dates. Compute discovery and validation independently.
            for stage in sorted(set(stages)):
                masks={p:(stages==stage)&(phases==p) for p in ("discovery","validation","test")}
                counts={p:int(m.sum()) for p,m in masks.items()}
                if bet=="ワイド" and n>=3:
                    ts=((1,3),(2,3));a=table[:,[ix[t] for t in ts]].sum(axis=1)
                    baseline.append(dict(field=n,stage=stage,bet=bet,pattern=key(ts),**{p:metrics(a,2,m) for p,m in masks.items()}))
                if min(counts["discovery"],counts["validation"])<12:
                    continue
                options=[]
                for ts,kind in pats:
                    k=len(ts);a=table[:,[ix[t] for t in ts]].sum(axis=1)
                    d=metrics(a,k,masks["discovery"]);v=metrics(a,k,masks["validation"])
                    # Report all historical candidates; only earlier periods may determine selection.
                    item=dict(field=n,stage=stage,bet=bet,pattern=key(ts),kind=kind,points=k,
                              discovery_roi=d["roi"],discovery_profit=d["profit"],discovery_n=d["races"],discovery_hits=d["hits"],discovery_exmax=d["profit_without_largest"],
                              validation_roi=v["roi"],validation_profit=v["profit"],validation_n=v["races"],validation_hits=v["hits"],validation_exmax=v["profit_without_largest"])
                    rows.append(item)
                    # Predetermined comparison: positive before and after removal of biggest payout in BOTH periods.
                    # No requirement to select a rule and no test-period information.
                    if min(d["profit_without_largest"],v["profit_without_largest"])>0:
                        score=min(d["profit_without_largest"]/d["stake"],v["profit_without_largest"]/v["stake"])
                        options.append((score,ts,kind,d,v))
                if not options:continue
                score,ts,kind,d,v=max(options,key=lambda q:(q[0],-len(q[1]),q[1]))
                a=table[:,[ix[t] for t in ts]].sum(axis=1)
                q=dict(field=n,stage=stage,bet=bet,pattern=key(ts),kind=kind,score=score,discovery=d,validation=v,test=metrics(a,len(ts),masks["test"]))
                selected.append(q)
                for i in np.flatnonzero(masks["test"]):
                    test_ledger.append(dict(race_id=rs[i]["id"],date=rs[i]["date"],stage=stage,field=n,bet=bet,rank_pattern=key(ts),points=len(ts),payout=float(a[i]),tickets=key([canon([rank_cars[i][j-1] for j in t],ordered) for t in ts])))
                print("RULE",json.dumps(q,ensure_ascii=False),flush=True)
            print("SEARCH",n,bet,len(pats),len(rs),flush=True)
    pd.DataFrame(rows).to_csv(OUT/"pattern_discovery.csv.gz",index=False,compression="gzip")
    pd.DataFrame(test_ledger).to_csv(OUT/"test_ledger.csv",index=False)
    report=dict(status="research_only",races=len(races),pattern_evaluations=len(rows),selected_rules=selected,original_wide_baseline=baseline,
       limitations=["Original published rate code not located; unchanged research proxy (365 days, same exact class preference, 20 pseudo starts).","2026 H1 already examined in prior rounds; no untouched holdout.","Minimum 12 races per discovery and validation stage/field group, fixed before run; may be too few for reliable evidence.","Search covers fixed rank-only 1-3 ticket patterns; no line/odds filtering, no probability correction.","Multiple comparisons and selection bias remain; not a production or profit guarantee."])
    (OUT/"summary.json").write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False))
    print("COMPLETE",len(races),len(rows),len(selected),flush=True)
