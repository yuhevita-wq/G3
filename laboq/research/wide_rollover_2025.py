"""Replay wide tickets chosen from historical racecards, without using odds."""
import csv
import io
import itertools
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import date

def pair(a,b):return tuple(sorted((a,b)))
def table(archive,name):
    with archive.open(name) as stream:
        yield from csv.DictReader(io.TextIOWrapper(stream,encoding='utf-8-sig'))
def load(path):
    out=[];coverage=Counter();seen=set()
    with zipfile.ZipFile(path) as source:
        for name in source.namelist():
            if not name.startswith('raw/') or not name.endswith('.zip') or not re.search('202[56]',name):continue
            with zipfile.ZipFile(io.BytesIO(source.read(name))) as raw:
                entries=defaultdict(dict);paid=defaultdict(dict);result=defaultdict(dict)
                for r in table(raw,'entries.csv'):
                    if r['score']:entries[r['race_id']][int(r['car_no'])]=float(r['score'])
                for r in table(raw,'payouts.csv'):
                    if r['ticket_type']=='ワイド' and r['status']=='paid' and re.fullmatch(r'[1-9]=[1-9]',r['combination']):
                        paid[r['race_id']][pair(*map(int,r['combination'].split('=')))]=int(r['payout_yen'])
                for r in table(raw,'results.csv'):
                    if r['finish_position'] in {'1','2','3'}:
                        result[r['race_id']][int(r['car_no'])]=int(r['finish_position'])
                for r in table(raw,'races.csv'):
                    rid=r['race_id'];d=r['race_date']
                    if rid in seen:continue
                    seen.add(rid);coverage['raw']+=1
                    if not (r['meeting_grade']=='F1' and r['entry_count']=='7' and r['race_type'].startswith(('Ｓ級','S級'))):continue
                    coverage['field_grade']+=1
                    line=r['predicted_line_formation']
                    if not re.fullmatch(r'[1-7](?:[-/][1-7]){6}',line) or not re.fullmatch(r'\d\d:\d\d',r['start_time']):continue
                    ls=[tuple(map(int,x.split('-'))) for x in line.split('/')]
                    if sorted(c for l in ls for c in l)!=list(range(1,8)) or set(entries[rid])!=set(range(1,8)):continue
                    ranks=result[rid]
                    if sorted(ranks.values())!=[1,2,3] or set(paid[rid])!=set(itertools.combinations(sorted(ranks),2)) or min(paid[rid].values())<100:continue
                    out.append((d,r['start_time'],rid,ls,entries[rid],paid[rid]))
    return sorted(out),coverage
METHODS=('上位得点2人','合計得点首位ライン前2人','上位2ラインの先頭','上位3人のワイドBOX','首位ライン前2人と次位先頭のBOX')
FILTERS=('なし','上位2人が同ライン','上位2人が別ライン','首位ライン前2人が次位に2点差以上','首位ライン前2人が次位に2点差未満')
def choices(r):
    ls,scores=r[3:5]
    order=sorted(scores,key=lambda x:(-scores[x],x))
    lines=sorted((l for l in ls if len(l)>=2),key=lambda l:(-sum(scores[c] for c in l[:2]),l))
    same=any(set(order[:2])<=set(l) for l in ls)
    diff=sum(scores[c] for c in lines[0][:2])-sum(scores[c] for c in lines[1][:2]) if len(lines)>=2 else None
    ts=[(pair(*order[:2]),), (pair(*lines[0][:2]),) if lines else (),
        (pair(lines[0][0],lines[1][0]),) if len(lines)>=2 else (),
        tuple(itertools.combinations(sorted(order[:3]),2)),
        tuple(itertools.combinations(sorted((*lines[0][:2],lines[1][0])),2)) if len(lines)>=2 else ()]
    return ts,(True,same,not same,diff is not None and diff>=2,diff is not None and diff<2)
def daily(rows,method,gate):
    selected={}
    for r,ts,allowed in rows:
        if r[0] not in selected and allowed[gate] and ts[method]:
            selected[r[0]]=(r,ts[method])
    return list(selected.values())
def run(picks,legs,seed=1000):
    end=[];cash=seed;stage=0;invested=paid=hits=0;completed=0
    for r,ts in picks:
        units=cash//100;used=units*100
        q,e=divmod(units,len(ts))
        if not q:
            end.append(cash);cash=seed;stage=0;units=10;used=1000;q,e=divmod(units,len(ts))
        gain=sum((q+(i<e))*r[5].get(t,0) for i,t in enumerate(ts))
        invested+=used;paid+=gain;hits+=gain>0;before=cash;cash=cash-used+gain;stage+=1
        if cash<=before or stage==legs:
            completed+=int(cash>before and stage==legs)
            end.append(cash);cash=seed;stage=0
    if stage:end.append(cash)
    base=len(end)*seed;net=sum(end)-base
    high=max(end,default=0)
    return dict(races=len(picks),hits=hits,sessions=len(end),completed=completed,
                invested=invested,payout=paid,net=net,sessionReturn=sum(end)/base if base else None,
                sessionWithoutBest=(sum(end)-high)/(base-seed) if base>seed else None,
                largestCashout=high)
def flat_by_structure(rows):
    out=defaultdict(lambda:[0,0,0])
    for r,ts,allowed in rows:
        for i,yes in enumerate(allowed):
            if not yes:continue
            tickets=ts[1]
            if not tickets:continue
            p=sum(r[5].get(k,0) for k in tickets)
            a=out[FILTERS[i]];a[0]+=1;a[1]+=int(p>0);a[2]+=p
    return dict(out)
raw,coverage=load(sys.argv[1])
splits={
 '2025前半':[r for r in raw if r[0]<'2025-07-01'],
 '2025後半':[r for r in raw if '2025-07-01'<=r[0]<'2026-01-01'],
 '2026前半':[r for r in raw if '2026-01-01'<=r[0]<'2026-07-01'],
}
data={k:[(r,*choices(r)) for r in v] for k,v in splits.items()}
configs=list(itertools.product(range(len(METHODS)),range(len(FILTERS)),(1,2,3)))
def evaluate(config,rows):
    m,g,l=config
    return run(daily(rows,m,g),l)
fit={c:evaluate(c,data['2025前半']) for c in configs}
eligible=[c for c in configs if fit[c]['races']>=60 and fit[c]['sessions']>=20]
ranking=lambda c:(fit[c]['sessionWithoutBest'],fit[c]['sessionReturn'],fit[c]['races'])
winner=max(eligible,key=ranking)
rollover=max((c for c in eligible if c[2]>=2),key=ranking)
strategies={'全条件の最上位':winner,'2段以上の最上位':rollover,'比較基準':(1,0,3)}
result=dict(coverage=dict(coverage),populations={k:len(v) for k,v in splits.items()},tested=len(configs),
    method=METHODS[winner[0]],filter=FILTERS[winner[1]],legs=winner[2],
    winner={k:evaluate(winner,v) for k,v in data.items()},
    strategies={label:dict(method=METHODS[c[0]],filter=FILTERS[c[1]],legs=c[2],periods={k:evaluate(c,v) for k,v in data.items()}) for label,c in strategies.items()},
    structure={k:flat_by_structure(v) for k,v in data.items()},
    configurations=[dict(method=METHODS[c[0]],filter=FILTERS[c[1]],legs=c[2],train=fit[c]) for c in configs])
print(json.dumps(result,ensure_ascii=False,indent=2))
