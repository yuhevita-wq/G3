"""Prepare frozen source versions and final-odds records for audit-market-drift.mjs."""
import sys,pathlib,json,subprocess,tarfile,io,gzip
out=pathlib.Path(sys.argv[1]).resolve();out.mkdir(parents=True,exist_ok=True)
meta=json.loads(pathlib.Path('docs/market-drift-audit-20261104.json').read_text())
for version in meta['versions']:
 target=out/'engines'/str(version['n']);target.mkdir(parents=True,exist_ok=True)
 archived=subprocess.run(['git','archive',version['sha'],'lib'],capture_output=True,check=True)
 with tarfile.open(fileobj=io.BytesIO(archived.stdout)) as source:source.extractall(target,filter='data')
records=[]
with gzip.open(sys.argv[2],'rt') as source:
 for line in source:
  r=json.loads(line);odds=r['odds'].get('3連単',{})
  if odds:records.append({'raceId':r['race_id'],'raceType':r['race_type'],'odds':odds})
(out/'market.json').write_text(json.dumps(records,separators=(',',':')))
print('Prepared',len(meta['versions']),'source versions and',len(records),'market records')
