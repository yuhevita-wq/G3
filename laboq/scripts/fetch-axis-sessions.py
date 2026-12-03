"""Fetch venue session labels from public daily headers; never infer from results.
Usage: python scripts/fetch-axis-sessions.py --cache /absolute/work/cache --output /absolute/work/sessions.json
"""
import argparse,concurrent.futures,datetime,json,pathlib,re,urllib.request
parser=argparse.ArgumentParser();parser.add_argument('--cache',required=True);parser.add_argument('--output',required=True);args=parser.parse_args()
root=pathlib.Path(__file__).resolve().parents[1];cache=pathlib.Path(args.cache);cache.mkdir(parents=True,exist_ok=True)
files=sorted((root/'public/data/days').glob('*.json'))
def read_day(file):
 date=file.stem;dest=cache/(date+'.html')
 try:
  if dest.exists():html=dest.read_text()
  else:
   req=urllib.request.Request('https://keirin.kdreams.jp/kaisai/'+date.replace('-','/')+'/',headers={'User-Agent':'Mozilla/5.0 (compatible; HaruqRiderBank/1.0)'})
   with urllib.request.urlopen(req,timeout=20) as res:html=res.read().decode('utf-8')
   dest.write_text(html)
  found={}
  for section in re.split(r'<div[^>]*class="kaisai-list"[^>]*>',html)[1:]:
   header=section.split('</h3>')[0]
   session='morning' if re.search(r'icon_status\s+morning',header) else 'midnight' if re.search(r'icon_status\s+s3',header) else 'night' if re.search(r'icon_status\s+s2',header) else 'day'
   for rid in re.findall(r'/racedetail/(\d{16})/',section):found[rid]=session
  return date,found,None
 except Exception as error:return date,{},str(error)
sessions={};errors=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 for i,(date,found,error) in enumerate(pool.map(read_day,files),1):
  sessions.update(found)
  if error:errors.append({'date':date,'error':error})
  if i%100==0:print('daily',i,'/',len(files),'errors',len(errors),flush=True)
pathlib.Path(args.output).write_text(json.dumps({'source':'https://keirin.kdreams.jp/kaisai/YYYY/MM/DD/','sessions':sessions,'errors':errors},ensure_ascii=False))
print('sessions',len(sessions),'errors',len(errors))
