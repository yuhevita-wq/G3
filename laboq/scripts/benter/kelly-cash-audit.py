"""Independent official cash and allocation integrity checks, no JS imports."""
import gzip,json,pathlib,collections,math
root=pathlib.Path('/workspace/work/laboq-benter-20261108')
def rows(name):
 with gzip.open(root/name,'rt') as f:
  for line in f:yield json.loads(line)
source={r['id']:r for r in rows('prepared.jsonl.gz') if r['month']>='2026-05'};stats=collections.defaultdict(lambda:collections.Counter());days=collections.defaultdict(lambda:collections.Counter());records=0
for r in rows('kelly-ledger.jsonl.gz'):
 x=source[r['id']];a=r['allocation'];assert len({(t['kind'],t['key']) for t in a})==len(a)
 if not r['converged']:assert not a
 for t in a:
  assert t['unit']==100*math.floor(100000*t['fraction']/100)>0
  assert t['key'] in x['markets'][t['kind']]['quotes']
 assert sum(t['fraction'] for t in a)<=1/3+1e-8
 stake=sum(t['unit'] for t in a);paid=sum(t['unit']*x['payouts'][t['kind']]['payouts'].get(t['key'],0)//100 for t in a)
 assert (stake,paid)==(r['stake'],r['paid']);records+=1
 for key in [r['scope'],r['scope']+'/'+x['month']]:
  s=stats[key];s['targets']+=1;s['purchases']+=bool(a);s['unconverged']+=not r['converged'];s['hits']+=paid>0;s['points']+=len(a);s['stake']+=stake;s['paid']+=paid;s['maxPayout']=max(s['maxPayout'],paid);days[key][r['date']]+=paid-stake
for key,s in stats.items():
 equity=0;peak=0;dd=0
 for day,net in sorted(days[key].items()):equity+=net;peak=max(peak,equity);dd=max(dd,peak-equity)
 s['profit']=s['paid']-s['stake'];s['roi']=100*s['paid']/s['stake'] if s['stake'] else None;s['roiExMax']=100*(s['paid']-s['maxPayout'])/s['stake'] if s['stake'] else None;s['maxPayoutShare']=s['maxPayout']/s['paid'] if s['paid'] else None;s['dailyMaxDrawdown']=dd
old=json.load(open(root/'checks/kelly-evaluation.json'))
for key,s in old['totals'].items():
 for k,v in s.items():assert math.isclose(stats[key][k],v,abs_tol=1e-8),(key,k)
old['totals']=stats;old['independentCashRecords']=records;(root/'checks/kelly-evaluation.json').write_text(json.dumps(old,indent=2));audit={'success':True,'independentImplementation':'Python cash calculation from original official payouts','records':records,'races':len(source),'mismatches':0};(root/'checks/kelly-cash-independent.json').write_text(json.dumps(audit,indent=2));print(json.dumps({'audit':audit,'full':stats['full'],'haruq':stats['haruq']}))
