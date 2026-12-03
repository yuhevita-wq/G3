"""Research-only final boards. Immutable gzip copies, bounded concurrency.

Does not touch original datasets or infer pre-off availability. The exact target
IDs are fixed before any request; previously hit-selected HTML is not a cohort.
"""
import concurrent.futures,datetime,gzip,hashlib,json,pathlib,re,time,urllib.request
ROOT=pathlib.Path('/workspace/work/laboq-v9');DEST=ROOT/'raw-pages';DEST.mkdir(exist_ok=True)
rows=[json.loads(l) for l in open('/workspace/work/integrated-12/data/replay.jsonl')]
dates=sorted({r['date'] for r in rows});dailydir=ROOT/'daily';dailydir.mkdir(exist_ok=True)
HEADERS={'User-Agent':'Mozilla/5.0 (compatible; LaboqResearch/9.0)','Accept-Language':'ja'}
def get(url):
 time.sleep(.2)
 with urllib.request.urlopen(urllib.request.Request(url,headers=HEADERS),timeout=25) as f:
  if f.status!=200:raise RuntimeError('HTTP '+str(f.status))
  raw=f.read(2000001)
  if len(raw)>2000000:raise RuntimeError('Response too large')
  return raw
def day(d):
 p=pathlib.Path('/workspace/work/axis-audit/daily')/(d+'.html');dest=dailydir/(d+'.html.gz')
 try:
  if p.exists():text=p.read_text()
  elif dest.exists():text=gzip.decompress(dest.read_bytes()).decode()
  else:
   raw=get('https://keirin.kdreams.jp/kaisai/'+d.replace('-','/')+'/');dest.write_bytes(gzip.compress(raw,mtime=0));text=raw.decode()
  return {rid:url for url,rid in re.findall(r'(https://keirin\.kdreams\.jp/[a-z]+/racedetail/(\d{16})/)',text)}
 except Exception:return {}
urls={}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 for data in pool.map(day,dates):urls.update(data)
print('mapped',len(urls),'target',len(rows),flush=True)
def fetch(r):
 old=pathlib.Path('/workspace/work/axis-audit/results')/(r['id']+'.html');dest=DEST/(r['id']+'.html.gz')
 if old.exists():return {'id':r['id'],'status':'existing_cache','sha256':hashlib.sha256(old.read_bytes()).hexdigest()}
 if dest.exists():return {'id':r['id'],'status':'cached_v9','sha256':hashlib.sha256(gzip.decompress(dest.read_bytes())).hexdigest()}
 try:
  url=urls[r['id']]+'?pageType=odds&kakeshikiType=3rentan';raw=get(url)
  if b'JS_ODDSCONTENTS_3rentan' not in raw:raise RuntimeError('Market contents absent')
  dest.write_bytes(gzip.compress(raw,mtime=0))
  return {'id':r['id'],'status':'fetched_final','url':url,'fetchedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sha256':hashlib.sha256(raw).hexdigest()}
 except Exception as e:return {'id':r['id'],'status':'failed','error':str(e)}
records=[]
with open(ROOT/'checks/final-board-fetch.jsonl','w') as log:
 with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
  for record in pool.map(fetch,rows):
   records.append(record);log.write(json.dumps(record)+'\n');log.flush()
   if len(records)%200==0:print('boards',len(records),'failed',sum(x['status']=='failed' for x in records),flush=True)
print('complete',len(records),'failed',sum(x['status']=='failed' for x in records),flush=True)
