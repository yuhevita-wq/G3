"""Descriptive market-structure census; uses actual v56 ranks and all official payout combinations.
No price prediction, no final-price filtering, no change to deployed code."""
import csv,gzip,itertools,json,re,sqlite3,shutil,unicodedata,math
from pathlib import Path
from collections import defaultdict,Counter
A=Path("replay-artifact");O=Path("v56-census-output");O.mkdir(exist_ok=True)
P={"ワイド":"wide","2車単":"exacta","2車複":"quinella","3連複":"trio","3連単":"trifecta"}
def norm(s):return re.sub(r"\s+","",unicodedata.normalize("NFKC",str(s or "")))
def key(c,m):return "-".join(map(str,c if m in ("exacta","trifecta") else sorted(c)))
def phase(d):return 0 if d<"2025-07-01" else 1 if d<"2026-01-01" else 2 if d<"2026-04-01" else 3
def stage(s):
 s=re.sub(r"^[SA]\d?級","",s)
 return {"一予選":"一次予選","二予":"二次予選","二予選":"二次予選","初特選":"初日特選","特別優秀":"特秀"}.get(s,s)
ledger={(r["id"],r["market"]):r for r in csv.DictReader((A/"settlement-ledger.csv").open())}
paid=defaultdict(lambda:defaultdict(dict)); line_archive={}
for year in (2025,2026):
 p=O/f"db-{year}.sqlite"
 with gzip.open(f"data/ready/g3_{year}.sqlite.gz","rb") as a,p.open("wb") as b:shutil.copyfileobj(a,b)
 with sqlite3.connect(p) as db:
  db.row_factory=sqlite3.Row
  for x in db.execute("SELECT race_id,predicted_line_formation FROM races"):
   line_archive[str(x["race_id"])]=[tuple(map(int,re.findall(r"\d+",part))) for part in norm(x["predicted_line_formation"]).split("/") if re.findall(r"\d+",part)]
  for x in db.execute("select race_id,ticket_type,combination,payout_yen,status from payouts"):
   rid=str(x["race_id"]);m=P.get(norm(x["ticket_type"]))
   if not m or (rid,m) not in ledger or norm(x["status"]).lower()!="paid":continue
   k=key(list(map(int,re.findall(r"\d+",norm(x["combination"])))),m)
   assert k not in paid[rid][m]
   paid[rid][m][k]=int(norm(x["payout_yen"]))
 p.unlink()
# stats: ticket count, hit count, gross payout, gross squared, max payout.
# Maintain meeting-level aggregates to avoid treating correlated tickets as independent races.
def new():return [0,0,0,0,0]
def upd(z,p):
 z[0]+=1;z[1]+=p>0;z[2]+=p;z[3]+=p*p;z[4]=max(z[4],p)
groups=defaultdict(lambda:[new() for _ in range(4)]); quality=Counter(); count=Counter()
baseline=defaultdict(lambda:[new() for _ in range(4)])
# Cohorts defined by rank, actual line topology, and stage, never using outcomes.
# Each family is a separate descriptive partition, not a combined set of bets.
for path in sorted(A.glob("replay-*.json")):
 obj=json.loads(path.read_text());assert obj["sourceCommit"]=="202d33f073ca89d89eb0bf6de30108ad2497635a"
 for v in obj["venueDays"]:
  for r in v["races"]:
   rid=r["id"];p=phase(r["date"]);rank={x["car"]:i+1 for i,x in enumerate(r["independentTopThreeRates"])}
   if len(rank)<5 or (rid,"wide") not in ledger:continue
   lines=[tuple(l) for l in (r["inputCoverage"]["lineup"] or [])];other=line_archive.get(rid,[])
   if lines==other:quality["exact"]+=1
   elif sorted(lines)==sorted(other):quality["line_order_only"]+=1
   elif sorted(tuple(sorted(l)) for l in lines)==sorted(tuple(sorted(l)) for l in other):quality["within_line_order_diff"]+=1
   else:quality["membership_or_missing_diff"]+=1
   loc={c:(i,j,len(l)) for i,l in enumerate(lines) for j,c in enumerate(l)}
   if set(loc)!=set(rank) or sum(map(len,lines))!=len(rank):quality["invalid_line"]+=1;continue
   st=stage(ledger[rid,"wide"]["stage"]);n=len(rank);cars=sorted(rank)
   for m in P.values():
    if (rid,m) not in ledger:continue
    orig={t["key"]:t["unit"] for t in r["markets"][m]["tickets"]}
    official=paid[rid][m]
    assert sum(official.get(k,0)*u//100 for k,u in orig.items())==int(ledger[rid,m]["payout"])
    count["audited_bundles"]+=1
    size=3 if m in ("trio","trifecta") else 2
    comb=itertools.permutations(cars,size) if m in ("exacta","trifecta") else itertools.combinations(cars,size)
    # Each candidate is scored at a common 100 yen, without assuming it could be priced pre-deadline.
    for cs in comb:
     k=key(cs,m);pay=official.get(k,0);count["candidate_tickets"]+=1;count[m]+=1
     # Unordered tickets use independent-rank order for role/line comparisons.
     cs=cs if m in ("exacta","trifecta") else tuple(sorted(cs,key=rank.get))
     rr=tuple(rank[c] for c in cs)
     rel=tuple(int(loc[a][0]==loc[b][0]) for a,b in itertools.combinations(cs,2))
     roles=tuple("solo" if loc[c][2]==1 else "lead" if loc[c][1]==0 else "follow" for c in cs)
     adjacency=tuple(int(loc[a][0]==loc[b][0] and abs(loc[a][1]-loc[b][1])==1) for a,b in itertools.combinations(cs,2))
     # Exact rank groups vs coarse line-role categories; no search over free thresholds.
     rb=tuple("top3" if q<=3 else "mid" if q<=6 else "tail" for q in rr)
     tags=[("all",()),("rank",rr),("line",rel),("roles",roles),("rank_line",(rr,rel)),
       ("stage_line",(st,rel)),("stage_rank_band",(st,rb)),("rank_band_line_role",(rb,rel,roles)),
       ("stage_rank_line",(st,rr,rel)),("stage_role_adjacency",(st,roles,adjacency))]
     for fam,sig in tags:upd(groups[(m,n,fam,sig)][p],pay)
     if k in orig:upd(baseline[(m,n)][p],pay)
 print("CENSUS_MONTH",path.name,dict(count),flush=True)
def met(z):
 n,h,g,sq,mx=z
 return dict(tickets=n,hits=h,stake=n*100,payout=g,profit=g-100*n,roi=round(g/n,3) if n else None,hit_rate=round(100*h/n,3) if n else None,avg_hit_payout=round(g/h,2) if h else None,profit_exmax=g-100*n-mx)
def merge(a,b):return [a[i]+b[i] for i in range(4)]+[max(a[4],b[4])]
report=[];stable=[];family_counts=Counter()
for (m,n,fam,sig),stats in groups.items():
 row=dict(market=m,field=n,family=fam,signature=sig,periods=[met(z) for z in stats],test=met(merge(stats[2],stats[3])))
 report.append(row);family_counts[fam]+=1
 # Predeclared descriptive replication screen: not an independent validation or buy recommendation.
 if min(stats[0][0],stats[1][0])>=100 and min(stats[0][1],stats[1][1])>=10 and all(z[2]-100*z[0]-z[4]>0 for z in stats[:2]):
  stable.append(row)
# Rank on 2025 only; disclose 2026 after freezing ordering.
stable.sort(key=lambda r:min(x["roi"] for x in r["periods"][:2]),reverse=True)
out={"source":"202d33f073ca89d89eb0bf6de30108ad2497635a","count":dict(count),"line_quality":dict(quality),"family_counts":dict(family_counts),"groups":len(report),"replicated_2025_groups":len(stable),"positive_both_2026":sum(all(x["profit"]>0 for x in r["periods"][2:]) for r in stable),"stable":stable,"baseline_100yen":{f"{m}|{n}":[met(z) for z in s] for (m,n),s in baseline.items()},"limits":["All-candidate retrospective descriptive census; no odds used as predictors","Overlapping cohort definitions and reused dates; not independent trading validation","Line discrepancies retained from archived v56 inputs; report shows normalized comparison","No claim that selected cohort can be purchased profitably in future"]}
(O/"summary.json").write_text(json.dumps(out,ensure_ascii=False,indent=2))
with gzip.open(O/"all-cohorts.jsonl.gz","wt",encoding="utf-8") as f:
 for r in report:f.write(json.dumps(r,ensure_ascii=False)+"\n")
print("CENSUS_SUMMARY",json.dumps({k:v for k,v in out.items() if k not in ("stable","baseline_100yen")},ensure_ascii=False),flush=True)
for r in stable[:20]:print("REPLICATION",json.dumps(r,ensure_ascii=False),flush=True)
