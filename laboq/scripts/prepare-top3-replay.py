"""Convert the prior complete mark observation CSV into compact immutable replay inputs."""
import csv,gzip,json,itertools,sys
with gzip.open(sys.argv[1],'rt',newline='') as source,gzip.open(sys.argv[2],'wt') as target:
 for rid,group in itertools.groupby(csv.DictReader(source),lambda r:r['race_id']):
  conditions={};results={};date=None
  for r in group:
   date=r['date'];car=int(r['car']);results[car]=[int(r['started']),int(r['finish']) if r['finish'] else None]
   if r['condition']=='integrated':continue
   a=conditions.setdefault(r['condition'],{}).setdefault(r['axis'],[])
   a.append([car,int(r['history_n']),int(r['history_first']),int(r['history_second']),int(r['history_third']),r['current']])
  target.write(json.dumps({'raceId':rid,'date':date,'conditions':conditions,'results':results},separators=(',',':'))+'\n')
