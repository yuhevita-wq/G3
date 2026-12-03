import collections,gzip,json,pathlib,sys
root=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else '/workspace/work/laboq-v9')
expected={r['id']:r for r in map(json.loads,gzip.open('/workspace/work/laboq-expansion-20261107/checks/expected.jsonl.gz','rt'))}
totals=collections.defaultdict(lambda:collections.Counter())
def update(t,keys,payouts):
 paid=sum(payouts.get(k,0) for k in keys);t['targets']+=1;t['purchases']+=bool(keys);t['hits']+=paid>0;t['points']+=len(keys);t['stake']+=100*len(keys);t['paid']+=paid;t['profit']+=paid-100*len(keys);t['maxPayout']=max(t['maxPayout'],paid);t['equity']+=paid-100*len(keys);t['peak']=max(t['peak'],t['equity']);t['maxDrawdown']=max(t['maxDrawdown'],t['peak']-t['equity'])
for line in gzip.open(root/'study.jsonl.gz','rt'):
 r=json.loads(line)
 if not r['completeSeven']:continue
 for view,keys in expected[r['id']]['expanded'].items():
  assert len(set(keys))==len(keys)
  for period in ['H1',r['month']]+(['evaluation'] if r['month']>='2026-05' else ['selection'] if r['month']=='2026-04' else []):update(totals[(view,period)],keys,r['payouts']['trifecta']['payouts'])
out={}
for (view,period),v in totals.items():
 v['roi']=100*v['paid']/v['stake'] if v['stake'] else None;v['roiExMax']=100*(v['paid']-v['maxPayout'])/v['stake'] if v['stake'] else None;out.setdefault(view,{})[period]=dict(v)
(root/'research/v8-common-controls.json').write_text(json.dumps(out,indent=2));print(json.dumps({view:r['evaluation'] for view,r in out.items()},indent=2))
