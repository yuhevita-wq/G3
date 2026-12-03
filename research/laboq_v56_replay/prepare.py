"""Join original archived LaboQ cards to independent G3 official results.
Only ordinary, complete, no-refund settlements; no final odds as pre-race data."""
import gzip,sqlite3,json,re,itertools,unicodedata,shutil
from pathlib import Path
from collections import Counter,defaultdict
ROOT=Path("laboq"); OUT=Path("v56_replay_output");OUT.mkdir(exist_ok=True)
DATA=ROOT/"public/data"; P={"ワイド":"wide","2車単":"exacta","2車複":"quinella","3連複":"trio","3連単":"trifecta"}
def norm(s):return re.sub(r"\s+","",unicodedata.normalize("NFKC",str(s or "")))
def integer(v):
    if not re.fullmatch(r"\d+",norm(v)):raise ValueError("not integer")
    return int(norm(v))
def group(db,table):
    out=defaultdict(list)
    for x in db.execute("SELECT * FROM "+table):out[str(x["race_id"])].append(dict(x))
    return out
def key(c,ordered=False):return "-".join(map(str,c if ordered else sorted(c)))
def expected(p):
    return {"wide":{key(c) for c in itertools.combinations(p,2)},"exacta":{key(p[:2],True)},"quinella":{key(p[:2])},"trio":{key(p)},"trifecta":{key(p,True)}}
def main():
    audit=Counter(); batches=defaultdict(lambda:{"cards":[],"rows":[]}); files={}
    for year in (2025,2026):
        src=Path(f"data/ready/g3_{year}.sqlite.gz"); dest=OUT/f"g3_{year}.sqlite"
        with gzip.open(src,"rb") as a,dest.open("wb") as b:shutil.copyfileobj(a,b)
        db=sqlite3.connect(dest);db.row_factory=sqlite3.Row
        es,rs,ps=(group(db,t) for t in ("entries","results","payouts"))
        for raw in db.execute("SELECT * FROM races ORDER BY race_date,race_id"):
            r=dict(raw);rid=str(r["race_id"]);date=norm(r["race_date"]);audit["source_races"]+=1
            if date not in files:
                path=DATA/"days"/(date+".json")
                cards=json.loads(path.read_text()) if path.exists() else []
                files[date]={str(c["id"]):c for c in cards}
            card=files[date].get(rid)
            if not card or not card.get("entries"):audit["missing_card"]+=1;continue
            try:
                ent={integer(x["car_no"]):x for x in es[rid]}
                ce={int(x["car"]):x for x in card["entries"]}
                if set(ent)!=set(ce) or any(x.get("absent") for x in ce.values()):raise ValueError("entry_mismatch_or_absent")
                if any(norm(ent[c].get("player_name"))!=norm(ce[c]["name"]) for c in ce):raise ValueError("rider_name_mismatch")
                if card["date"]!=date:raise ValueError("date_mismatch")
                fin={integer(x["car_no"]):integer(x["finish_position"]) for x in rs[rid]}
                if set(fin)!=set(ce) or sorted(fin.values())!=list(range(1,len(ce)+1)):raise ValueError("nonstandard_finish")
                podium=tuple(sorted(fin,key=fin.get)[:3])
                pays={k:{} for k in P.values()}
                for x in ps[rid]:
                    kind=P.get(norm(x["ticket_type"]))
                    if not kind:continue
                    if norm(x["status"]).lower()!="paid":raise ValueError("nonstandard_payout")
                    k=key([int(c) for c in re.findall(r"\d+",norm(x["combination"]))],kind in ("exacta","trifecta"))
                    if k in pays[kind]:raise ValueError("duplicate_payout")
                    pays[kind][k]=integer(x["payout_yen"])
                if any(set(pays[k])!=v or min(pays[k].values())<=0 for k,v in expected(podium).items()):raise ValueError("payout_mismatch")
            except (ValueError,KeyError,TypeError) as e:audit["reject:"+str(e)]+=1;continue
            # Supply only directly archived published inputs, no inferred tactics or line.
            card=json.loads(json.dumps(card,ensure_ascii=False))
            rawlines=[[int(c) for c in re.findall(r"\d+",p)] for p in norm(r.get("predicted_line_formation")).split("/")]
            rawlines=[p for p in rawlines if p]
            if sorted(c for p in rawlines for c in p)==sorted(ce):
                if not card.get("lines"):card["lines"]=rawlines;audit["line_from_g3_archive"]+=1
                elif card["lines"]!=rawlines:audit["line_sources_differ"]+=1
            if not card.get("lines"):audit["line_missing"]+=1
            for entry in card["entries"]:
                if entry.get("tactics"):continue
                e=ent[entry["car"]]
                try:
                    f=[integer(e[k]) for k in ("first_count","second_count","third_count","outside_count")]
                    b=integer(e["b_count"])
                    if sum(f)>0:entry["tactics"]={"starts":sum(f),"back":b,"finishes":f}
                except (ValueError,KeyError,TypeError):pass
            audit["tactics_complete" if all(e.get("tactics") for e in card["entries"]) else "tactics_incomplete"]+=1
            def market(k):return {"status":"confirmed","payouts":[{"key":s,"yen":v} for s,v in pays[k].items()],"refundCars":[],"refundFrames":[],"allRefund":False}
            markets={k:market(k) for k in pays}
            for k in ("frameExacta","frameQuinella"):markets[k]={"status":"unavailable","payouts":[],"refundCars":[],"refundFrames":[],"allRefund":False}
            result={"raceId":rid,"status":"confirmed","finishes":[{"car":c,"name":ce[c]["name"],"rank":v,"status":str(v)} for c,v in fin.items()],"markets":markets,"source":"G3 archived official payout","fetchedAt":""}
            # Independently check the original wide archive used by replay, when present.
            wp=DATA/"wide-streak"/(date+".json")
            if wp.exists():
                w=json.loads(wp.read_text()).get(rid)
                if w and (w["payout"]!=pays["wide"] or {int(k):v for k,v in w["ranks"].items()}!=fin):
                    audit["wide_archive_conflict"]+=1;continue
            batch=batches[date[:7]];batch["cards"].append(card);batch["rows"].append({"race":card,"result":result,"deadline":None,"odds":None,"markets":None})
            audit["accepted"]+=1
        db.close();dest.unlink()
    for m,b in batches.items():(OUT/f"input-{m}.json").write_text(json.dumps(b,ensure_ascii=False))
    (OUT/"coverage.json").write_text(json.dumps(dict(audit),ensure_ascii=False,indent=2))
    print("COVERAGE",json.dumps(audit,ensure_ascii=False),flush=True)
    if audit["accepted"]<500:raise RuntimeError("insufficient matched race cards")
if __name__=="__main__":main()
