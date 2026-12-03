"""Independent accounting/DOM audit. No production code imports.

Run after prepare + study. lxml uses popularity/ranking tables for unordered
triples and a separate column-first matrix parser for the other quoted boards.
"""
import collections,gzip,hashlib,itertools,json,math,pathlib,sys
import lxml.html
import numpy as np
ROOT=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else '/workspace/work/laboq-v9');OUT=ROOT/'research'
def read(path):return json.load(gzip.open(path,'rt')) if str(path).endswith('.gz') else json.load(open(path))
source={}
for line in gzip.open(ROOT/'study.jsonl.gz','rt'):
 r=json.loads(line);source[r['id']]={k:r[k] for k in ['date','month','win','payouts','frameByCar','entries','markets','completeSeven']}
KINDS=['trifecta','trio','exacta','quinella','wide','frameExacta','frameQuinella'];IDS=['3rentan','3renhuku','2shatan','2shahuku','wide','2wakutan','2wakuhuku'];errors=[];prices=0;pages=0;payoutChecks=0;capped=0
def text(e):return ''.join(e.itertext()).strip().replace(',','')
def number(e):
 import re
 s=''.join(e.itertext()).replace(',','');s=re.sub(r'\s+','',s).replace('〜','～')
 if not re.fullmatch(r'\d+(?:\.\d+)?(?:～\d+(?:\.\d+)?)?',s):return None
 p=list(map(float,s.split('～')));return (p[0],p[-1]) if p[0]>=1 and p[-1]>=p[0] else None
for id,r in ([] if '--cash-only' in sys.argv else source.items()):
 old=pathlib.Path('/workspace/work/axis-audit/results')/(id+'.html');new=ROOT/'raw-pages'/(id+'.html.gz')
 if not old.exists() and not new.exists():continue
 doc=lxml.html.fromstring(old.read_bytes() if old.exists() else gzip.decompress(new.read_bytes()));pages+=1
 for kind,section in zip(KINDS,IDS):
  area=doc.xpath('//*[@id=$id]',id='JS_ODDSCONTENTS_'+section);actual={}
  if not area:continue
  if kind=='trio':
   for item in area[0].xpath('.//span[@class="num"]'):
    parts=text(item).split('=')
    if len(parts)==3 and all(p.isdigit() for p in parts):
     q=item.getparent().xpath('./span[@class="odds"]')
     if q and number(q[0]):actual['-'.join(map(str,sorted(map(int,parts))))]=number(q[0])
  elif kind=='trifecta':
   for table in area[0].xpath('.//table'):
    first=table.xpath('.//span[@class="number"]');head=table.xpath('./tr[th[@rowspan="2"]]|./tbody/tr[th[@rowspan="2"]]')
    if not first or not head:continue
    a=int(text(first[0]));cols=[int(text(c)) for c in head[0].xpath('./th[@class]') if text(c).isdigit()]
    for row in table.xpath('./tr|./tbody/tr'):
     th=row.xpath('./th[1]');td=row.xpath('./td')
     if not th or not text(th[0]).isdigit() or len(td)!=len(cols):continue
     c=int(text(th[0]));
     for b,cell in zip(cols,td):
      q=number(cell)
      if q and len({a,b,c})==3:actual[f'{a}-{b}-{c}']=q
  else:
   tables=area[0].xpath('.//table[@class="odds_table"]')
   if not tables:continue
   table=tables[0];rows=table.xpath('./tr|./tbody/tr');cols=[]
   for row in rows:
    heads=row.xpath('./th');numeric=[int(text(c)) for c in heads if text(c).isdigit()]
    if len(numeric)>2 and not cols:cols=numeric;continue
    if not cols or not heads or not text(heads[0]).isdigit():continue
    second=int(text(heads[0]));cells=row.xpath('./td')
    if len(cells)!=len(cols):continue
    for first,cell in zip(cols,cells):
     q=number(cell)
     if not q:continue
     pair=[first,second]
     if kind in ['quinella','wide','frameQuinella']:pair.sort()
     actual['-'.join(map(str,pair))]=q
  expected={k:(v['low'],v['high']) for k,v in r['markets'].get(kind,{}).get('quotes',{}).items()}
  if actual!=expected:errors.append({'id':id,'kind':kind,'missing':len(set(expected)-set(actual)),'extra':len(set(actual)-set(expected)),'changed':sum(k in expected and expected[k]!=v for k,v in actual.items())})
  prices+=len(actual)
  p=r['payouts'].get(kind,{})
  if p.get('status')=='confirmed':
   for key,yen in p['payouts'].items():
    q=actual.get(key)
    if not q:continue
    payoutChecks+=1
    if q[0]==q[1]==9999.9 and yen>999990:capped+=1;continue
    if not q[0]*100-.1<=yen<=q[1]*100+.1:errors.append({'id':id,'kind':kind,'key':key,'officialYen':yen,'quotedRange':q})
 if pages%1000==0:print('independent DOM',pages,'mismatches',len(errors),flush=True)
assert not errors, json.dumps(errors[:10],ensure_ascii=False)
domPath=ROOT/'checks/independent-dom.json';inputHash=hashlib.sha256((ROOT/'study.jsonl.gz').read_bytes()).hexdigest()
if '--cash-only' in sys.argv:
 dom=json.load(open(domPath));assert dom['inputHash']==inputHash;pages=dom['pages'];prices=dom['prices'];payoutChecks=dom['payoutChecks'];capped=dom['capped']
else:
 dom={'inputHash':inputHash,'pages':pages,'prices':prices,'payoutChecks':payoutChecks,'capped':capped,'mismatches':0};domPath.write_text(json.dumps(dom,indent=2))
if '--dom-only' in sys.argv:print(json.dumps(dom,indent=2));sys.exit(0)
report=read(OUT/'report.json.gz');want={(r['mask'],r['strategy']):r for r in report['results']};sums=collections.defaultdict(lambda:collections.Counter());monthly=collections.defaultdict(lambda:collections.Counter());daily=collections.defaultdict(lambda:collections.Counter());hashes={k:hashlib.sha256() for k in want};rows=0
for line in gzip.open(OUT/'all-ledger.jsonl.gz','rt'):
 x=json.loads(line);r=source[x['id']];case=(x['mask'],x['strategy']);period='selection' if r['month']=='2026-04' else 'evaluation';keys=x['keys'];assert len(set(keys))==len(keys)
 paid=0
 for t in keys:
  kind,key=t.split(':');assert kind in KINDS;assert r['payouts'][kind]['status']=='confirmed';assert key in r['markets'][kind]['quotes'];paid+=r['payouts'][kind]['payouts'].get(key,0)
 stake=len(keys)*100;assert (stake,paid)==(x['stake'],x['paid']);hashes[case].update(line.encode())
 for target in [sums[(case,period)],monthly[(case,r['month'])]]:
  target['targets']+=1;target['purchases']+=bool(keys);target['skips']+=not keys;target['hits']+=paid>0;target['points']+=len(keys);target['stake']+=stake;target['paid']+=paid;target['profit']+=paid-stake;target['maxPayout']=max(target['maxPayout'],paid)
 daily[case][r['date']]+=paid-stake;rows+=1
for case,row in want.items():
 assert hashes[case].hexdigest()==row['hash']
 for p in ['selection','evaluation']:
  for key,value in sums[(case,p)].items():assert value==row[p][key],(case,p,key,value,row[p][key])
 for month,value in row['monthly'].items():
  for key,n in monthly[(case,month)].items():assert n==value[key]
# Studentized max statistic across all 310 portfolios, day-cluster resampling.
# Exploratory dependence diagnostic; these periods were already researched.
days=sorted({d for v in daily.values() for d in v if d>='2026-05-01'});cases=list(want);a=np.array([[daily[c][d] for c in cases] for d in days],dtype=float);D=len(days);sd=a.std(axis=0,ddof=1);se=sd/np.sqrt(D);t=np.divide(a.mean(axis=0),se,out=np.zeros(len(cases)),where=se>0);centered=a-a.mean(axis=0);rng=np.random.default_rng(20261107);B=2000;maxima=[];selected=(report['selected']['mask'],report['selected']['strategy']);idx=cases.index(selected);selectedSums=[]
for _ in range(B):
 sample=rng.integers(0,D,D);mean=centered[sample].mean(axis=0);maxima.append(np.max(np.divide(mean,se,out=np.zeros(len(cases)),where=se>0)));selectedSums.append(a[sample,idx].sum())
diagnostic={'method':'2000 paired day-cluster bootstrap samples, studentized max over310; post-selection diagnostic, not pristine unknown validation','days':D,'selectedProfitCI95':np.quantile(selectedSums,[.025,.975]).tolist(),'selectedFamilywiseP':(1+sum(v>=t[idx] for v in maxima))/(B+1),'bestObservedStudentizedMean':float(max(t))}
summary={'success':True,'officialPagesCompared':pages,'quoteCellsCompared':prices,'payoutRangeChecks':payoutChecks,'cappedWinningPrices':capped,'domMismatches':0,'portfolios':len(want),'ledgerRows':rows,'cashMismatches':0,'monthlyMismatches':0,'hashMismatches':0,'multiplicityDiagnostic':diagnostic}
(ROOT/'checks/independent-audit.json').write_text(json.dumps(summary,indent=2));print(json.dumps(summary,indent=2))
