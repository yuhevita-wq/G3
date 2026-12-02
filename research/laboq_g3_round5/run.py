"""Round 5 matched-race comparison: fixed rate proxy, nonrate, fused and adaptive selection."""
import os,sys,shutil,subprocess
from pathlib import Path
ROOT=Path.cwd()
sys.path.insert(0,str(ROOT/"research/laboq_g3_round3"))
import expand_and_train as h
h.build()
tmp=Path(os.environ["RUNNER_TEMP"])/"g3-round5"
tmp.mkdir(exist_ok=True)
v1=tmp/"laboq_g3_specialist";v4=tmp/"laboq_g3_nonrate"
shutil.copytree(ROOT/"research/laboq_g3_specialist",v1,dirs_exist_ok=True)
shutil.copytree(ROOT/"research/laboq_g3_nonrate",v4,dirs_exist_ok=True)
replace=h.replace
adapter=Path(os.environ["RUNNER_TEMP"])/"contextual_schema.py"
replace(adapter,"for year in (2025,2026):","for year in (2024,2025,2026):")
replace(adapter,'if not "2025-01-01"<=date<="2026-10-31":continue','if not "2024-04-01"<=date<="2026-06-30":continue')
p=v1/"train.py"
replace(p,"for y in (2025,2026):","for y in (2023,2024,2025,2026):")
replace(p,'if r["date"]<"2025-04-01":','if r["date"]<"2024-04-01":')
replace(p,'sources.append(dict(year=y,sha256=sha,commit=HISTORY))','sources.append(dict(year=y,sha256=sha,commit=HISTORY if y>=2025 else "see expanded_history_audit.json"))')
p=v4/"train.py"
replace(p,'OUT=Path("g3_nonrate_output")','OUT=Path("g3_round2_output")')
replace(p,'src.fetch=fetch','''sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"laboq_g3_specialist"))
import train as rate_engine
rate_engine.OUT=OUT
rate_engine.CACHE=CACHE
src.fetch=rate_engine.g3_fetch''')
replace(p,'return "train" if d<"2024-01-01" else "policy" if d<"2025-01-01" else "validation" if d<"2026-01-01" else "test"','return "train" if d<"2025-01-01" else "policy" if d<"2025-07-01" else "validation" if d<"2026-01-01" else "test"')
replace(p,'for y in range(2022,2027):','for y in (2024,2025,2026):')
replace(p,'    races=enrich([r for r in src.load() if not re.search("A級|チャレンジ|ガールズ|女子",r["exact_type"]) and all(v["rider_class"] in ("SS","S1","S2") for v in r["features"])])','''    raw=[r for r in src.load() if not re.search("A級|チャレンジ|ガールズ|女子",r["exact_type"]) and all(v["rider_class"] in ("SS","S1","S2") for v in r["features"])]
    matched,cov,history=rate_engine.load_rates(raw)
    races=enrich(matched)
    (OUT/"matched_rate_audit.json").write_text(json.dumps(dict(coverage=cov,history=history),ensure_ascii=False,indent=2))
    print("MATCHED_RATE_COVERAGE",json.dumps(cov),flush=True)''')
replace(p,'    modes={"score":score,"tactics":score+tactics,"line":score+tactics+line,"context":score+tactics+line+context,"published_form":score+tactics+line+context+public}','''    rate=["rate","rate_rank","rate_count","exact_class","rate_gap","rate_std","rate_mean","field"]
    modes={"rate_only":rate,"rate_line":rate+line+context,"nonrate":score+tactics+line+context,"published_form":score+tactics+line+context+public,"fused":list(dict.fromkeys(rate+score+tactics+line+context+public))}''')
# All scopes are trained on the identical matched population and time split.
replace(p,'    audit=dict(total=len(races),','''    # Train blend weights on policy data only, not validation/test. Keep all members
    # available to the later action selector, which uses a separate validation period.
    policy_rider=phases[rr]=="policy"
    candidates=[]
    for w in (0.,.25,.5,.75,1.):
        p=w*predictions["rate_line"]+(1-w)*predictions["published_form"]
        candidates.append((float(log_loss(y[policy_rider],p[policy_rider],labels=[0,1,2,3])),w))
    _,w=min(candidates)
    predictions["blend"]=w*predictions["rate_line"]+(1-w)*predictions["published_form"]
    models["blend"]=dict(rate_line_weight=w,published_form_weight=1-w)
    accuracy["blend"]={}
    for s in ("policy","validation","test"):
        mask=phases[rr]==s;p=predictions["blend"]
        accuracy["blend"][s]=dict(position_logloss=float(log_loss(y[mask],p[mask],labels=[0,1,2,3])),top3_brier=float(brier_score_loss(y[mask]<3,p[mask,:3].sum(axis=1))))
    print("FEATURE_ABLATION","blend",json.dumps(accuracy["blend"]),"weight",w,flush=True)
    audit=dict(total=len(races),''')
replace(p,'independent_top3_used=False','independent_top3_used=True,rate_formula="unchanged round1 proxy; not certified live parity",matched_population=True')
replace(p,'    (OUT/"nonrate_audit.json")','    (OUT/"integration_audit.json")')
# Scope-safe features: no rate model confidence can cross into nonrate decision.
replace(p,'        for scope in ("no_rates","published_form_allowed"):\n            allowed=np.array([scope!="no_rates" or a[0]!="published_form" for a in acts])\n            cols=[c for c in D if scope!="no_rates" or not c.startswith("published_form_")]','''        scopes={"rate_system":{"rate_only","rate_line"},"nonrate_system":{"nonrate","published_form"},"fused_system":{"fused","blend"},"all_systems":set(predictions)}
        for scope,enabled in scopes.items():
            allowed=np.array([a[0] in enabled for a in acts])
            other=set(predictions)-enabled
            cols=[c for c in D if not any(c.startswith(m+"_") for m in other)]''')
# Add predeclared rate-rank axis candidates for comparability with prior research.
replace(p,'        if ordered:seqs["axis_both"]=[t for t in ranking if a in t[:2]]','''        if ordered:seqs["axis_both"]=[t for t in ranking if a in t[:2]]
        for j,c in enumerate(sorted(r["cars"],key=lambda c:(-r["features"][r["cars"].index(c)]["rate"],c))[:3],1):
            seqs[f"rate{j}_axis"]=[t for t in ranking if (t[0]==c if ordered else c in t)]
            if ordered:seqs[f"rate{j}_both"]=[t for t in ranking if c in t[:2]]''')
# Nonrate action paths must not use rate-derived anchor, including in their training policy.
replace(p,'allowed=np.array([a[0] in enabled for a in acts])','allowed=np.array([a[0] in enabled and not (scope=="nonrate_system" and a[1].startswith("rate")) for a in acts])')
# Freeze strict candidate selection by validation before evaluating aggregate performance.
replace(p,'results={};ledger=[];diagnostics=[];portfolio=[];reg_models={}','results={};ledger=[];diagnostics=[];portfolio=[];reg_models={};portfolio_candidates=defaultdict(list)')
replace(p,'                for tag,q in (("discovery",found),("strict",stable)):', '''                if stable[0]!="abstain":
                    selected=[]
                    for i in np.flatnonzero(E&(stable[2]>=0)):
                        j=int(stable[2][i])
                        selected.append(dict(date=dates[i],race_id=races[idx[i]]["id"],stage=s,bet=bet,model=acts[j][0],structure=acts[j][1],points=int(k[j]),stake_yen=float(100*k[j]),payout_yen=float(pay[i,j]),tickets=json.dumps(tickets.get((i,j),[]))))
                    portfolio_candidates[scope,s].append((stable[4]["profit_yen"],bet,selected))
                for tag,q in (("discovery",found),("strict",stable)):''')
replace(p,'    pd.DataFrame(ledger).to_csv(OUT/"test_ledger.csv",index=False)','''    portfolio_summary={}
    for scope in ("rate_system","nonrate_system","fused_system","all_systems"):
        rows=[]
        for s in sorted(set(stages)):
            cs=portfolio_candidates.get((scope,s),[])
            if cs:rows.extend(max(cs,key=lambda a:(a[0],a[1]))[2])
        rows.sort(key=lambda r:(r["date"],r["race_id"]))
        assert len({r["race_id"] for r in rows})==len(rows)
        stake=sum(r["stake_yen"] for r in rows);ret=sum(r["payout_yen"] for r in rows)
        flows=np.r_[0,np.cumsum([r["payout_yen"]-r["stake_yen"] for r in rows])]
        hit=sum(r["payout_yen"]>0 for r in rows)
        portfolio_summary[scope]=dict(eligible=int(te.sum()),selected=len(rows),hits=hit,hit_rate_pct=100*hit/len(rows) if rows else None,stake_yen=stake,payout_yen=ret,profit_yen=ret-stake,roi_pct=100*ret/stake if stake else None,max_drawdown_yen=float(np.max(np.maximum.accumulate(flows)-flows)),profit_without_largest_payout=ret-stake-max((r["payout_yen"] for r in rows),default=0))
        for row in rows:portfolio.append(dict(scope=scope,**row))
        print("PORTFOLIO",scope,json.dumps(portfolio_summary[scope]),flush=True)
    pd.DataFrame(portfolio).to_csv(OUT/"portfolio.csv",index=False)
    pd.DataFrame(ledger).to_csv(OUT/"test_ledger.csv",index=False)''')
replace(p,'dict(audit=audit,accuracy=accuracy,results=results,limitations=','dict(audit=audit,accuracy=accuracy,results=results,portfolio=portfolio_summary,limitations=')
replace(p,'"No independent top3 feature or history requirement; published form is separate comparator."','"Frozen round1 independent rate proxy, not certified live LaboQ parity. Matched samples across all models."')
replace(p,'"2022-2026 H1 G3 archives; only standard settled S-class races with all five payouts accepted."','"2024 April–2026 H1 G3 matched history; 2022/23 excluded from direct comparison. Prior direct-combination models remain separate artifacts."')
# Compile before execution, preserve original files and output provenance.
subprocess.run([sys.executable,"-m","py_compile",str(p),str(v1/"train.py")],check=True)
shutil.copy2(p,h.OUT/"generated_round5_train.py")
subprocess.run([sys.executable,str(p)],check=True)
