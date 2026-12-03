"""Summarize original replay output, audit every recorded settlement.
The original source determines bets and stake. No learned gate is imputed."""
import json,collections,csv
from pathlib import Path
O=Path("v56_replay_output"); rows=[];gaps=collections.Counter()
for path in sorted(O.glob("replay-*.json")):
    data=json.loads(path.read_text()); inp=json.loads((O/path.name.replace("replay-","input-")).read_text())
    assert data["sourceCommit"]=="202d33f073ca89d89eb0bf6de30108ad2497635a"
    cards={c["id"]:c for c in inp["cards"]}; official={r["race"]["id"]:r["result"] for r in inp["rows"]}
    seen=set()
    for venue in data["venueDays"]:
        for r in venue["races"]:
            rid=r["id"];assert rid not in seen;seen.add(rid);card=cards[rid]
            for kind,m in r["markets"].items():
                b=m["balance"];t=m["tickets"]
                if not t:gaps[kind+":no_tickets"]+=1;continue
                if not b or b["payout"] is None:gaps[kind+":unsettled"]+=1;continue
                pay={p["key"]:p["yen"] for p in official[rid]["markets"][kind]["payouts"]}
                units=[(z["key"],z["unit"]) for z in t]
                assert len(set(k for k,u in units))==len(units),(rid,kind)
                assert sum(u for k,u in units)==b["stake"],(rid,kind,"stake")
                assert sum(pay.get(k,0)*u//100 for k,u in units)==b["payout"],(rid,kind,"payout")
                rows.append(dict(id=rid,date=r["date"],track=r["track"],stage=card["type"],field=len(card["entries"]),market=kind,
                    points=len(t),stake=b["stake"],payout=b["payout"],profit=b["profit"],hit=bool(b["hit"]),
                    recommendation=m["recommendation"],tactics_complete=len(r["inputCoverage"]["tacticsCars"])==len(card["entries"]),lineup=bool(r["inputCoverage"]["lineup"])))
            for k,v in r["learned"]["purchase"].items():gaps["learned:"+k+":"+v["status"]]+=1
    assert seen==set(cards)
def summarize(rs):
    stake=sum(r["stake"] for r in rs);pay=sum(r["payout"] for r in rs)
    # aggregate per day so arbitrary order of simultaneous races does not affect drawdown
    byday=collections.defaultdict(int)
    for r in rs:byday[r["date"]]+=r["profit"]
    run=peak=dd=0
    for day in sorted(byday):
        run+=byday[day];peak=max(peak,run);dd=max(dd,peak-run)
    return dict(races=len({r["id"] for r in rs}),race_market_bundles=len(rs),hits=sum(r["hit"] for r in rs),points=sum(r["points"] for r in rs),
        stake=stake,payout=pay,profit=pay-stake,roi=round(100*pay/stake,4) if stake else None,day_close_drawdown=dd,
        profit_without_max_bundle=pay-stake-max((r["payout"] for r in rs),default=0))
assert rows
with (O/"settlement-ledger.csv").open("w") as f:
    w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
summary={"source":"202d33f073ca89d89eb0bf6de30108ad2497635a","coverage":json.loads((O/"coverage.json").read_text()),"gaps":dict(gaps),"all":summarize(rows),"markets":{},"year_market":{},"stage_market":{}}
for key,fn in [("markets",lambda r:r["market"]),("year_market",lambda r:r["date"][:4]+"|"+r["market"]),("stage_market",lambda r:r["stage"]+"|"+r["market"])]:
    groups=collections.defaultdict(list)
    for r in rows:groups[fn(r)].append(r)
    summary[key]={k:summarize(v) for k,v in sorted(groups.items())}
summary["wide_recommended_diagnostic"]=summarize([r for r in rows if r["market"]=="wide" and r["recommendation"]])
summary["limitations"]=["Retrospective replay of current v56, not actual historical purchases.","Default same-line extra off, original virtual stake, standard settlements only.","Historical cards and published G3 tactics/line archive may differ from actual live input; coverage reported.","No pre-cutoff odds supplied; learned purchase gates and odds-dependent display not reproduced.","Historical source parameters may have been trained on overlapping dates."]
(O/"summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2))
print("SUMMARY",json.dumps({k:v for k,v in summary.items() if k!="stage_market"},ensure_ascii=False),flush=True)
