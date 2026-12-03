"""Structural counterfactuals of frozen v56: no new probability model.
Replay only on the exact audited race population, official payout keys.
All variants fixed before scoring; no data-dependent search of rank patterns."""
import csv,gzip,itertools,json,re,sqlite3,shutil,unicodedata
from pathlib import Path
from collections import defaultdict,Counter
A=Path("replay-artifact");O=Path("v56-structure-output");O.mkdir(exist_ok=True)
P={"ワイド":"wide","2車単":"exacta","2車複":"quinella","3連複":"trio","3連単":"trifecta"}
def key(c,m):return "-".join(map(str,c if m in ("exacta","trifecta") else sorted(c)))
def norm(s):return re.sub(r"\s+","",unicodedata.normalize("NFKC",str(s or "")))
def phase(date):return "D" if date<"2025-07-01" else "V" if date<"2026-01-01" else "T1" if date<"2026-04-01" else "T2"
def stage(s):return {"一予選":"一次予選","二予":"二次予選","二予選":"二次予選","初特選":"初日特選","特別優秀":"特秀"}.get(s,s)
ledger={(r["id"],r["market"]):r for r in csv.DictReader((A/"settlement-ledger.csv").open())}
official=defaultdict(lambda:defaultdict(dict))
for year in (2025,2026):
 p=O/f"db-{year}.sqlite"
 with gzip.open(f"data/ready/g3_{year}.sqlite.gz","rb") as a,p.open("wb") as b:shutil.copyfileobj(a,b)
 with sqlite3.connect(p) as db:
  db.row_factory=sqlite3.Row
  for x in db.execute("select race_id,ticket_type,combination,payout_yen,status from payouts"):
   rid=str(x["race_id"]);m=P.get(norm(x["ticket_type"]))
   if not m or (rid,m) not in ledger or norm(x["status"]).lower()!="paid":continue
   k=key([int(c) for c in re.findall(r"\d+",norm(x["combination"]))],m)
   assert k not in official[rid][m]
   official[rid][m][k]=int(norm(x["payout_yen"]))
 p.unlink()
rows=[];audit=Counter()
def record(r,m,name,ts):
 if not ts:return
 rid=r["id"];pd=official[rid][m];stake=sum(ts.values());pay=sum(pd.get(k,0)*u//100 for k,u in ts.items())
 rows.append({"id":rid,"date":r["date"],"phase":phase(r["date"]),"stage":stage(re.sub(r"^[SA]\d?級","",ledger[rid,m]["stage"])),"market":m,"variant":name,"stake":stake,"payout":pay,"hit":int(pay>0),"points":len(ts)})
 return stake,pay
def variant(m,ts,fn):
 out={}
 for k,u in ts.items():
  for c in fn(list(map(int,k.split("-")))):
   if len(set(c))!=len(c):continue
   k2=key(c,m)
   if k2 in out:assert out[k2]==u
   out[k2]=u
 return out
for path in sorted(A.glob("replay-*.json")):
 data=json.loads(path.read_text());assert data["sourceCommit"]=="202d33f073ca89d89eb0bf6de30108ad2497635a"
 for v in data["venueDays"]:
  for r in v["races"]:
   rid=r["id"];wp=[set(map(int,k.split("-"))) for k in r["wide"]["base"]]
   if len(wp)!=2:continue
   a=next(iter(wp[0]&wp[1]));b,c=sorted(wp[0]^wp[1]);core={a,b,c}
   lines=r["inputCoverage"]["lineup"] or [];loc={c:i for i,l in enumerate(lines) for c in l}
   rank={v["car"]:i for i,v in enumerate(r["independentTopThreeRates"])}
   b,c=sorted((b,c),key=rank.get)
   for m,md in r["markets"].items():
    if (rid,m) not in ledger:continue
    ts={t["key"]:t["unit"] for t in md["tickets"]}
    st,pa=record(r,m,"original",ts)
    assert st==int(ledger[rid,m]["stake"]) and pa==int(ledger[rid,m]["payout"]),(rid,m)
    audit["original_settlements"]+=1
    u=next(iter(ts.values()))
    if m=="wide":
     record(r,m,"core_other_pair",{key([b,c],m):u})
     record(r,m,"axis_higher_only",{key([a,b],m):u})
     record(r,m,"axis_lower_only",{key([a,c],m):u})
     record(r,m,"core_box",{**ts,key([b,c],m):u})
     if r["wide"]["sameLineExtra"]:record(r,m,"original_same_line_extra",{**ts,**{k:u for k in r["wide"]["sameLineExtra"]}})
    if m=="quinella":
     record(r,m,"core_box",{key(pair,m):u for pair in itertools.combinations(core,2)})
     record(r,m,"original_without_axis",{k:u for k,u in ts.items() if a not in map(int,k.split("-"))})
    if m=="exacta":
     record(r,m,"core_other_pair_both",{key([b,c],m):u,key([c,b],m):u})
     record(r,m,"higher_anchor_both",{key([x,y],m):u for x,y in ((b,a),(a,b),(b,c),(c,b))})
     record(r,m,"lower_anchor_both",{key([x,y],m):u for x,y in ((c,a),(a,c),(b,c),(c,b))})
     record(r,m,"original_axis_second",{k:u for k,u in ts.items() if int(k.split("-")[1])==a})
    if m=="trio":
     # preserve original third candidates, but permit the other two core riders as the pair.
     def alternate(cs):
      if a not in cs:return []
      outside=set(cs)-core
      return [[b,c,x] for x in outside]
     record(r,m,"other_core_pair_same_thirds",variant(m,ts,alternate))
     record(r,m,"core_triple_only",{key(core,m):u})
    if m=="trifecta":
     record(r,m,"same_three_axis_second",variant(m,ts,lambda cs:[[cs[1],cs[0],cs[2]]] if cs[0]==a else []))
     record(r,m,"same_three_axis_third",variant(m,ts,lambda cs:[[cs[1],cs[2],cs[0]]] if cs[0]==a else []))
     record(r,m,"same_three_reverse_first_two",variant(m,ts,lambda cs:[[cs[1],cs[0],cs[2]]]))
     record(r,m,"other_core_pair_same_thirds",variant(m,ts,lambda cs:[[b,c,x] for x in set(cs)-core]+[[c,b,x] for x in set(cs)-core]))
assert audit["original_settlements"]==len(ledger)
def met(rs):
 s=sum(x["stake"] for x in rs);p=sum(x["payout"] for x in rs);return dict(n=len(rs),hits=sum(x["hit"] for x in rs),stake=s,payout=p,profit=p-s,roi=round(100*p/s,2) if s else None,exmax=p-s-max((x["payout"] for x in rs),default=0))
with (O/"counterfactual-ledger.csv").open("w") as f:
 w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
groups=defaultdict(list);orig={(r["id"],r["market"]):r for r in rows if r["variant"]=="original"}
for r in rows:groups[r["market"],r["variant"]].append(r)
result={"audit":dict(audit),"variants":{},"stage_diagnostics":{},"limits":["Historical reused 2026, not independent new test","Exact v56 predictions fixed; no pre-race odds, no learned gate","Variants compared with baseline on identical races; stakes per point unchanged, point counts vary","No live modifications"]}
for (m,v),rs in sorted(groups.items()):
 keyname=m+"|"+v;result["variants"][keyname]={}
 for p in ("D","V","T1","T2","test"):
  q=[r for r in rs if r["phase"]==p or p=="test" and r["phase"] in ("T1","T2")];result["variants"][keyname][p]={"variant":met(q),"original_same_races":met([orig[r["id"],m] for r in q])}
 for st in sorted(set(r["stage"] for r in rs)):
  q=[r for r in rs if r["stage"]==st];result["stage_diagnostics"][keyname+"|"+st]={p:met([r for r in q if r["phase"]==p]) for p in ("D","V","T1","T2")}
print("AUDIT",json.dumps(audit),flush=True)
for k,v in result["variants"].items():print("VARIANT",k,json.dumps({p:z["variant"] for p,z in v.items()}),flush=True)
(O/"summary.json").write_text(json.dumps(result,ensure_ascii=False,indent=2))
