"""Normalize existing payout CSV copies without editing any source file."""
import collections,csv,glob,json,pathlib,sys
source=sys.argv[1] if len(sys.argv)>1 else '/workspace/work/profit-project/data/data';dest=pathlib.Path(sys.argv[2] if len(sys.argv)>2 else '/workspace/work/laboq-v9/payouts.json');rows={};conflicts=[]
for p in sorted(glob.glob(source+'/**/payouts.csv',recursive=True)):
 for r in csv.DictReader(open(p,encoding='utf-8-sig')):
  key=(r['race_id'],r['bet_code'],r['combination']);v=(r['status'],r['payout_yen'])
  if key in rows and rows[key]!=v:conflicts.append([key,rows[key],v])
  rows[key]=v
if conflicts:raise RuntimeError('Conflicting official payout rows: '+str(len(conflicts)))
out={}
for (id,kind,key),(status,amount) in rows.items():
 kind={'frame_exacta':'frameExacta','frame_quinella':'frameQuinella'}.get(kind,kind)
 if kind not in ['trifecta','trio','exacta','quinella','wide','frameExacta','frameQuinella']:continue
 m=out.setdefault(id,{}).setdefault(kind,{'status':status,'payouts':{}})
 if status=='paid':m['status']='confirmed';m['payouts']['-'.join(key.replace('=','-').split('-'))]=int(amount.replace(',',''))
 elif status=='not_offered':m['status']='not_offered'
dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(json.dumps(out,separators=(',',':')));print(json.dumps({'races':len(out),'conflicts':0,'output':str(dest)}))
