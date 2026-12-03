import pathlib,json,gzip,math,hashlib
root=pathlib.Path('/workspace/work/laboq-benter-20261108');cases={}
for l in gzip.open('/workspace/work/laboq-difficulty-20261107/cases.jsonl.gz','rt'):
 r=json.loads(l);cases[r['id']]=r
axes=['track','type','length','role'];marks=['◎','○','▲','△'];names=[]
for a in axes:names += [a+':'+m for m in marks]+[a+':missing',a+':logStarts',a+':win',a+':top2',a+':secondThird']
names += ['seed:first','seed:second','seed:third']
count=0;unratable=0
with gzip.open(root/'prepared.jsonl.gz','wt') as out:
 for l in gzip.open('/workspace/work/laboq-v9/study.jsonl.gz','rt'):
  r=json.loads(l);c=cases[r['id']];entries=[e for e in r['entries'] if not e.get('absent')];base=[list(map(int,k.split('-'))) for k in c['baseKeys']];features=[];known=[]
  for e in entries:
   x=[];seen=False
   for a in axes:
    row=next(z for z in next(z for z in c['axes'] if z['id']==a)['rows'] if z['entry']['car']==e['car']);n=row['starts'];valid=row['available'] and n>0;seen|=valid;x += [int(valid and row['mark']==m) for m in marks]+[int(not valid),math.log1p(n)/5 if valid else 0,row['first']/n if valid else 0,(row['first']+row['second'])/n if valid else 0,(row['second']+row['third'])/n if valid else 0]
   x += [int(any(t[k]==e['car'] for t in base)) for k in range(3)];features.append(x);known.append(seen)
  keys=['-'.join(map(str,[a['car'],b['car'],d['car']])) for a in entries for b in entries for d in entries if len({a['car'],b['car'],d['car']})==3];quotes=r['markets']['trifecta']['quotes'];assert all(k in quotes and quotes[k]['low']>0 for k in keys)
  inv=[1/quotes[k]['low'] for k in keys];z=sum(inv);q=[v/z for v in inv];win=r['win'];assert win in keys
  item={**{k:r[k] for k in ['id','date','month','n','track','entries','lines','frameByCar','markets','payouts']},'features':features,'ratable':known,'cars':[e['car'] for e in entries],'baseKeys':c['baseKeys'],'keys':keys,'q':q,'overround':z,'win':win,'target':keys.index(win),'winnerCar':int(win.split('-')[0])}
  out.write(json.dumps(item,ensure_ascii=False,separators=(',',':'))+'\n');count+=1;unratable+=not all(known)
(root/'features.json').write_text(json.dumps(names,ensure_ascii=False));(root/'checks/preparation.json').write_text(json.dumps({'races':count,'features':len(names),'unratableRaces':unratable,'allTrifectaMarketsComplete':True,'independentFeaturesUseNoOddsOrCurrentOutcome':True},indent=2));print({'races':count,'features':len(names),'unratable':unratable})
