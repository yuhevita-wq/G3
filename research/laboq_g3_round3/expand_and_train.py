"""Build older cross-grade S-class history, then run extended stage-market research."""
import csv,gzip,io,sqlite3,zipfile,json,hashlib,urllib.request,shutil,unicodedata,re,os,sys
from collections import Counter
from pathlib import Path
from datetime import date,timedelta

ROOT=Path.cwd()
OUT=ROOT/"g3_round2_output";OUT.mkdir(exist_ok=True)
CACHE=OUT/"cache";CACHE.mkdir(exist_ok=True)
G3="a589d9597f93e1f8e47ae891303a7b2d8daa1fd5"
MAIN="4e3696ff0ab8076c26cf8b455ebb1a1a6677fbdc"
sources=[]
def fetch(repo,sha,path,dest):
    url=f"https://raw.githubusercontent.com/yuhevita-wq/{repo}/{sha}/{path}"
    if not dest.exists():
        with urllib.request.urlopen(url,timeout=180) as f,dest.with_suffix(".partial").open("wb") as w:shutil.copyfileobj(f,w)
        dest.with_suffix(".partial").replace(dest)
    sources.append(dict(repo=repo,commit=sha,path=path,sha256=hashlib.sha256(dest.read_bytes()).hexdigest()))
    return dest
def norm(v):return unicodedata.normalize("NFKC",str(v or "")).strip()
def csvrows(p):
    with p.open(encoding="utf-8-sig",newline="") as f:return list(csv.DictReader(f))
def ziprows(z,name):
    matches=[p for p in z.namelist() if p.rsplit("/",1)[-1]==name]
    assert len(matches)==1,(name,matches)
    return list(csv.DictReader(io.StringIO(z.read(matches[0]).decode("utf-8-sig"))))
def actual_date(rid):
    assert re.fullmatch(r"\d{16}",rid),rid
    return (date(int(rid[2:6]),int(rid[6:8]),int(rid[8:10]))+timedelta(days=int(rid[10:12])-1)).isoformat()
def add(entries,results,grade,year,store,counts):
    def key(row):return norm(row.get("race_id")),norm(row.get("car_no"))
    rr={}
    for r in results:
        k=key(r)
        if k in rr:raise RuntimeError("duplicate result "+str(k))
        rr[k]=r
    for e in entries:
        rid,car=key(e); cls=norm(e.get("class"))
        if cls not in ("SS","S1","S2"):continue
        result=rr.get((rid,car))
        if result is None:counts[grade+"_missing_result"]+=1;continue
        name=norm(e.get("player_name")).replace(" ","")
        pref=norm(e.get("prefecture")).replace(" ","")
        term=norm(e.get("term"))
        if not all((name,pref,term)):counts[grade+"_missing_identity"]+=1;continue
        rn=norm(result.get("player_name")).replace(" ","")
        if rn and rn!=name:counts[grade+"_name_conflict"]+=1;continue
        day=norm(e.get("race_date")) or actual_date(rid)
        if not day.startswith(str(year)):counts[grade+"_outside_year"]+=1;continue
        pos=norm(result.get("finish_position")); label=norm(result.get("finish_text") or result.get("finish_label"))
        if label=="欠":continue
        if pos and not pos.isdigit():pos=""
        item=dict(race_id=rid,race_date=day,car_no=car,provisional_player_key="|".join((name,pref,term)),**{"class":cls},finish_position=pos,finish_label=label,result_status="full_result")
        k=(rid,car)
        if k in store:
            if store[k]!=item:raise RuntimeError("conflicting historical row "+str(k))
            counts[grade+"_duplicate"]+=1;continue
        store[k]=item;counts[grade+"_rows"]+=1
def build():
    audit={}
    for year in (2023,2024):
        store={};counts=Counter()
        # Same historical identity and grade rules as round one. Include S riders from
        # F1, G1/G2 and G3, never substitute G3-only history.
        for q in range(2 if year==2023 else 1,5):
            base=f"data/{year}/s_class_f1_all_parts/{year}_q{q}"
            e=fetch("keirin-market-analysis-",MAIN,base+"/entries.csv",CACHE/f"f1-{year}-{q}-entries.csv")
            r=fetch("keirin-market-analysis-",MAIN,base+"/results.csv",CACHE/f"f1-{year}-{q}-results.csv")
            add(csvrows(e),csvrows(r),"F1",year,store,counts)
        p=fetch("keirin-market-analysis-",MAIN,f"data/grade_races/g1g2/g1-g2-{year}-non-girls.zip",CACHE/f"g1g2-{year}.zip")
        with zipfile.ZipFile(p) as z:add(ziprows(z,"entries.csv"),ziprows(z,"results.csv"),"G1G2",year,store,counts)
        p=fetch("G3",G3,f"data/ready/g3_{year}.sqlite.gz",CACHE/f"g3_{year}.sqlite.gz")
        dbpath=p.with_suffix("")
        if not dbpath.exists():
            with gzip.open(p,"rb") as f,dbpath.open("wb") as w:shutil.copyfileobj(f,w)
        with sqlite3.connect(dbpath) as db:
            db.row_factory=sqlite3.Row
            add([dict(x) for x in db.execute("SELECT * FROM entries")],[dict(x) for x in db.execute("SELECT * FROM results")],"G3",year,store,counts)
        assert counts["F1_rows"]>10000 and counts["G3_rows"]>10000 and counts["G1G2_rows"]>1000,counts
        path=CACHE/f"rider{year}.csv.gz"
        with gzip.open(path,"wt",encoding="utf-8-sig",newline="") as f:
            w=csv.DictWriter(f,fieldnames=list(next(iter(store.values()))));w.writeheader();w.writerows(store.values())
        audit[str(year)]=dict(counts=counts,rider_rows=len(store),races=len({k[0] for k in store}))
    audit["sources"]=sources
    audit["coverage_limit"]="2023 F1 Q1 result file absent; 2023 F1 Q2-Q4 plus G1/G2 and G3, 2024 all quarters. 2025/26 use original pinned all-grade rider history. 2022/23 G3 not scored with incomplete lookback."
    (OUT/"expanded_history_audit.json").write_text(json.dumps(audit,ensure_ascii=False,indent=2))
    print("EXPANDED_HISTORY",json.dumps({k:v for k,v in audit.items() if k!="sources"},ensure_ascii=False),flush=True)

def replace(p,old,new):
    s=p.read_text();assert s.count(old)==1,(p,old,s.count(old));p.write_text(s.replace(old,new))
def run():
    build()
    # Work on copies in the runner workspace only; do not edit the frozen v1/v2 repository files.
    tmp=Path(os.environ["RUNNER_TEMP"])/"g3-expanded"
    tmp.mkdir(exist_ok=True)
    v1=tmp/"laboq_g3_specialist";v2=tmp/"laboq_g3_round2"
    shutil.copytree(ROOT/"research/laboq_g3_specialist",v1,dirs_exist_ok=True)
    shutil.copytree(ROOT/"research/laboq_g3_round2",v2,dirs_exist_ok=True)
    adapter=Path(os.environ["RUNNER_TEMP"])/"contextual_schema.py"
    replace(adapter,"for year in (2025,2026):","for year in (2024,2025,2026):")
    replace(adapter,'if not "2025-01-01"<=date<="2026-10-31":continue','if not "2024-04-01"<=date<="2026-06-30":continue')
    p=v1/"train.py"
    replace(p,"for y in (2025,2026):","for y in (2023,2024,2025,2026):")
    replace(p,'if r["date"]<"2025-04-01":','if r["date"]<"2024-04-01":')
    replace(p,'return "train" if d<"2025-10-01" else "policy" if d<"2026-01-01" else "validation" if d<"2026-04-01" else "test"','return "train" if d<"2025-01-01" else "policy" if d<"2025-07-01" else "validation" if d<"2026-01-01" else "test"')
    # Previously generated 2023/24 files are already in cache; the original fetch()
    # returns hashes without network when cached. Preserve rate math exactly.
    p=v2/"train_round2.py"
    replace(p,"for y in (2025,2026):","for y in (2024,2025,2026):")
    replace(p,'rate_status="unchanged_round1_proxy_not_certified_live_parity"','rate_status="unchanged_round1_proxy_expanded_cross_grade_history_not_certified_live_parity"')
    replace(p,'valid=[q for q in evals if q[4]["selected"]>=8 and q[4]["unit_net"]>0]','valid=[q for q in evals if q[4]["selected"]>=8 and q[4]["unit_net"]>0 and q[4]["profit_yen"]>0]')
    replace(p,'robust=[q for q in valid if q[4]["selected"]>=15 and q[4]["profit_without_largest_payout"]>0 and q[3]["unit_net"]>0]','robust=[q for q in valid if min(q[3]["selected"],q[4]["selected"])>=15 and min(q[3]["profit_without_largest_payout"],q[4]["profit_without_largest_payout"])>0 and min(q[3]["unit_net"],q[4]["unit_net"])>0]')
    replace(p,'"2025 history left-truncated; 2026 G3 through June."','"2023 F1 Q1 unavailable; start scoring April 2024. Older history rebuilt from F1/G1G2/G3; not independently complete. 2026 G3 through June."')
    replace(p,'"Historical holdout reused from round 1; no fresh generalization evidence."','"2026 H1 overlaps prior validation/test; no pristine future evidence. No test rows used for model or action selection."')
    # Keep the expanded source provenance explicit rather than falsely attributing
    # old cache files to the frozen 2025 source commit.
    p1=v1/"train.py"
    replace(p1,'sources.append(dict(year=y,sha256=sha,commit=HISTORY))','sources.append(dict(year=y,sha256=sha,commit=HISTORY if y>=2025 else "see expanded_history_audit.json"))')
    import subprocess
    subprocess.run([sys.executable,str(p)],check=True)
if __name__=="__main__":run()
