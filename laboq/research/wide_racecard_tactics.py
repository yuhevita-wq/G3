import csv,io,json,zipfile,sys,re
out={}
with zipfile.ZipFile(sys.argv[1]) as source:
 for name in source.namelist():
  if not name.startswith('raw/') or not re.search(r'202[56].*\.zip$',name): continue
  with zipfile.ZipFile(io.BytesIO(source.read(name))) as raw:
   with raw.open('entries.csv') as f:
    for r in csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig')):
     try:
      starts=sum(int(r[k]) for k in ('first_count','second_count','third_count','outside_count'))
      counts=[int(r[k]) for k in ('nige_count','makuri_count','sashi_count','mark_count')]
      back=int(r['b_count'])
      if starts<=0 or back>starts or sum(counts)>starts:continue
      out.setdefault(r['race_id'],{})[r['car_no']]={'starts':starts,'back':back,'finishes':counts}
     except ValueError:pass
print(json.dumps(out,separators=(',',':')))
