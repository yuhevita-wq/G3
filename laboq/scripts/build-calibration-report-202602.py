import csv,collections,hashlib,json,pathlib,zipfile
out=pathlib.Path(__import__('sys').argv[1]);dest=out/'deliverables';dest.mkdir(exist_ok=True)
read=lambda p:json.loads((out/p).read_text())
baseline=[json.loads(x) for x in (out/'final-input-baseline/baseline.jsonl').read_text().splitlines()]
original={r['raceId']:r for r in map(json.loads,(out/'baseline.jsonl').read_text().splitlines())}
evaluated=[json.loads(x) for p in ['final-development.records.jsonl','final-holdout.records.jsonl'] for x in (out/p).read_text().splitlines()]
results={r['raceId']:r for r in evaluated};dev=read('final-development.summary.json');hold=read('final-holdout.summary.json');audit=read('final-input-baseline/audit.json');freeze=read('candidate-freeze.json')
for p,digest in freeze['hashes'].items():assert hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()==digest,'Candidate changed after freezing: '+p
assert all(r['wins']==original[r['raceId']]['wins'] for r in baseline)
summary={'development':dev,'holdout':hold,'whole':{},'conditions':{},'sameOldPrefixes':{},'baselineCommit':freeze['sourceBaseline'],'candidateFreeze':freeze,'definition':'買い目と印配置の構成校正。確率・回収率の較正ではない。'}
for phase in ['before','after']:
 n=len(evaluated);tickets=sum(r[phase]['points'] for r in evaluated);hits=sum(r[phase]['hit'] for r in evaluated)
 summary['whole'][phase]={'races':n,'tickets':tickets,'hits':hits,'meanPoints':tickets/n,'hitRate':100*hits/n,'ticketsPerHit':tickets/hits,'pairs':sum(r[phase]['pair'] for r in evaluated),'thirdMiss':sum(r[phase]['thirdMiss'] for r in evaluated)}
summary['whole']['recovered']=sum(r['recovered'] for r in evaluated);summary['whole']['lost']=sum(r['before']['hit'] and not r['after']['hit'] for r in evaluated)
same=[]
for r in baseline:
 old=set(r['evaluation']['unified']['keys']);prefixes={k.rsplit('-',1)[0] for k in old};new=old|set(results[r['raceId']]['added'])
 if any(w.rsplit('-',1)[0] in prefixes for w in r['wins']):same.append((any(w in old for w in r['wins']),any(w in new and w.rsplit('-',1)[0] in prefixes for w in r['wins'])))
summary['sameOldPrefixes']={'races':len(same),'beforeHits':sum(a for a,b in same),'afterHits':sum(b for a,b in same),'beforeThirdMiss':sum(not a for a,b in same),'afterThirdMiss':sum(not b for a,b in same)}
for mode in ['none','class','grade','both','conditionUnion']:
 es=[r['evaluation'][mode] for r in baseline];summary['conditions'][mode]={'races':len(es),'tickets':sum(e['points'] for e in es),'hits':sum(e['hit'] for e in es),'meanPoints':sum(e['points'] for e in es)/len(es)}
summary['dataCorrections']={'gradeRaces':len(read('grade-repairs.json')['repairs']),'lineRaces':len(read('line-repairs-applied.json')['repairs']),'roleRows':len(read('line-repairs-applied.json')['beforeRoleFields']),'outcomesChanged':0,'unknownGradeInFebruary':len(audit['unknownGrade']),'unknownLinesInFebruary':len(audit['unknownLines'])}
(dest/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
def csv_write(name,header,rows):
 with (dest/name).open('w',encoding='utf-8-sig',newline='') as f:w=csv.writer(f);w.writerow(header);w.writerows(rows)
csv_write('全1958レース比較.csv',['レースID','日付','区分','競輪場','レース','グレード','確定組番','旧点数','新点数','旧的中','新的中','追加的中','追加組番','追加的中の根拠'],[[r['raceId'],r['date'],r['partition'],r['input']['race']['track'],r['input']['race']['no'],r['input']['race']['grade'],' / '.join(r['wins']),results[r['raceId']]['before']['points'],results[r['raceId']]['after']['points'],results[r['raceId']]['before']['hit'],results[r['raceId']]['after']['hit'],results[r['raceId']]['recovered'],' / '.join(results[r['raceId']]['added']),' / '.join(p['reason'] for p in results[r['raceId']]['winning']) if results[r['raceId']]['recovered'] else ''] for r in baseline])
labels={'none':'限定なし','class':'同級区分','grade':'同開催グレード','both':'両方限定','conditionUnion':'4条件の単純な和集合（比較専用）'}
csv_write('条件別比較.csv',['条件','レース数','的中レース','総点数','平均点数'],[[labels[k],v['races'],v['hits'],v['tickets'],v['meanPoints']] for k,v in summary['conditions'].items()])
marks=collections.defaultdict(lambda:collections.Counter())
for r in baseline:
 actual={x['car']:x['rank'] for x in r['results'] if x['starts']}
 for choice in r['choices']:
  if choice['id'] not in ['type','role']:continue
  axis=next(a for c in r['input']['conditions'] if c['id']==choice['basis'] for a in c['axes'] if a['id']==choice['id'])
  for row in axis['rows']:
   if row['mark']=='—' or not row['available'] or not row['starts'] or row['entry'].get('absent'):continue
   counter=marks[(choice['id'],row['mark'])];counter['n']+=1;rank=actual.get(row['entry']['car'])
   if rank in [1,2,3]:counter[str(rank)]+=1
mark_rows=[]
for axis in ['type','role']:
 for mark in ['◎','○','▲','△']:
  c=marks[(axis,mark)];mark_rows.append([axis,mark,c['n'],c['1'],c['2'],c['3'],100*c['1']/c['n'],100*c['2']/c['n'],100*c['3']/c['n']])
csv_write('主軸の印と実着順.csv',['項目','印','印付与回数','1着回数','2着回数','3着回数','1着率','2着率','3着率'],mark_rows)
source_manifest=[]
for fix in read('grade-repairs.json')['repairs']:
 p=out/'grade-sources'/(fix['date']+'.html');source_manifest.append({'raceId':fix['raceId'],'kind':'grade','source':fix['source'],'sha256':hashlib.sha256(p.read_bytes()).hexdigest()})
for fix in read('line-repairs-applied.json')['repairs']:
 p=out/'line-sources'/(fix['raceId']+'.html');source_manifest.append({'raceId':fix['raceId'],'kind':'line','source':fix['source'],'sha256':hashlib.sha256(p.read_bytes()).hexdigest()})
(dest/'source-manifest.json').write_text(json.dumps(source_manifest,ensure_ascii=False,indent=2))
(dest/'data-audit.json').write_text(json.dumps({'finalInput':audit,'gradeCorrections':read('grade-repairs.json'),'lineCorrections':read('line-repairs-applied.json'),'candidateFreeze':freeze},ensure_ascii=False,indent=2))
before=summary['whole']['before'];after=summary['whole']['after'];third=summary['sameOldPrefixes']
lines=['# 2026年2月 統合買い目・印配置の校正レポート','',
'## 結論','',f"全28日、1,959レースを確認。全員未出走の1レースを除く1,958レースを評価した。補正済みの同じ入力で、旧統合版{before['hits']}的中→修正版{after['hits']}的中、平均{before['meanPoints']:.2f}点→{after['meanPoints']:.2f}点。旧的中の喪失は0。",'',
'| 期間 | レース数 | 的中 旧→新 | 平均点数 旧→新 |','|---|---:|---:|---:|',f"| 前半1〜14日（原因調査） | 967 | {dev['before']['hits']}→{dev['after']['hits']} | {dev['before']['meanPoints']:.2f}→{dev['after']['meanPoints']:.2f} |",f"| 後半15〜28日（固定ルール確認） | 991 | {hold['before']['hits']}→{hold['after']['hits']} | {hold['before']['meanPoints']:.2f}→{hold['after']['meanPoints']:.2f} |",f"| 全体 | 1,958 | {before['hits']}→{after['hits']} | {before['meanPoints']:.2f}→{after['meanPoints']:.2f} |",'',
'**的中数の増加には点数増加を伴う。点数効率は全体でほぼ横ばい、後半ではわずかに低下した。点数を増やさず予測能力だけが上がったとは言えない。**','',
'## 見つかった原因と変更','',
'1. ▲・△の2着評価を買い目で使い切れていなかった。主軸内で◎○が揃うと1・2着をその2人へ閉じ、隣接する同ラインの▲△が2着、もう一方の上位印が3着になる形が落ちていた。実際の隣接ラインがある場合だけこの配置を追加した。',
'2. 開催グレードによる別の組を削りすぎていた。率の区間が分かれないことは、条件が同じことの証明ではない。主判断と同じ◎を軸とし、同グレードで◎○となる隣接ラインの組は別展開として残した。全4条件の買い目を無条件に足す方式にはしていない。',
'3. 3着の条件補完に20走の足切りを掛けていた。既存の1・2着の組をその条件でも支持し、主軸に印のある3着候補について、実際に生成された組番だけを継承する。標本の薄さは自信度に反映し、無印や同バンクだけの候補を一律追加しない。','',
f"旧版でも実際の1・2着を捉えていた同じ{third['races']}レースに限ると、3着抜けは{third['beforeThirdMiss']}→{third['afterThirdMiss']}。新たな1・2着捕捉が増えるため、母集団の変わる全3着抜け件数だけで評価しない。",'',
'## 具体例（前半のみ。ルールを作るための事例）','']
fixtures=json.loads(pathlib.Path('tests/fixtures/calibration-202602.json').read_text());by_base={r['raceId']:r for r in baseline}
for fixture in fixtures:
 r=by_base[fixture['raceId']];e=results[r['raceId']];race=r['input']['race'];winning=next(p for p in e['winning'] if p['id'].startswith(fixture['rule']));names={x['car']:x['name'] for x in race['entries']};combo=r['wins'][0]
 lines.extend([f"### {r['date']} {race['track']} {race['no']}R：{combo}",'',f"旧{e['before']['points']}点で不的中→新{e['after']['points']}点で的中。選手："+' → '.join(f'{car}番 {names[int(car)]}' for car in combo.split('-'))+'。','',winning['reason'],''])
lines+=['## 条件別の比較','', '| 条件 | 的中レース | 平均点数 |','|---|---:|---:|']
for k,v in summary['conditions'].items():lines.append(f"| {labels[k]} | {v['hits']} | {v['meanPoints']:.2f} |")
loss_before=dev['conditionLossesBefore']+hold['conditionLossesBefore'];loss_after=dev['conditionLossesAfter']+hold['conditionLossesAfter']
lines+=['',f"4条件のどれかでは当たっていたが統合で落ちた例は{loss_before}→{loss_after}。まだ残る。単純和集合との比較は点数が異なるため、的中数だけで同等の予測力とは比較できない。",'',
'## 入力・検証の監査','',
'- 公開開催一覧のレースIDと照合して127レースのグレード空欄を補正（2月65、以前62）。カードと選手履歴の両方を修復した。',
'- Webは保存並びがなければ公開出走表から補うため、その経路と入力を揃えた。125レースの公開並びを全選手・車番・レースIDで照合（2月69、以前56）。位置・人数・前方選手・ラインメンバーの921履歴行を修復した。既知の役割との矛盾、選手照合不一致はいずれも0。',
'- 並びパーサーが欠場車を必須要素に含め、実出走車だけの正しい並びを未取得にしていた。実出走対象の車番で照合するよう修正した。',
'- 全1,958レースの勝ち組番は修復前後で一致。結果は一切変更していない。同着15レースは成立する全順序で照合した。最終入力の2月のグレード空欄・並び欠損は0。',
'- 入力は2025-01-01以降かつ各対象日の前日まで。各レースごとに4条件の印を作り、Webと同じ生成関数を実行した。オッズ・払戻・対象結果は買い目生成に渡していない。',
'- 前半で構造別の補完を比較して3規則を固定。後半の結果を見て買い目規則を変更していない。固定時ハッシュを同梱した。',
'- 後半の初回比較後に、Webと保存データの並び取得経路の違いを見つけ、全欠損を一律に照合して再評価した。完全に未閲覧の独立した外部検証とは呼ばず、確認用後半と位置づける。最初の保存データだけによる途中結果は最終表に混ぜていない。','',
'## 未解決と限界','',
'- G1は48レースで4→4的中。後半G3も24レースで4→4で、改善を確認できていない。全グレードで有効と断定しない。',
'- 補正後も、どれかの条件では当たっていたのに統合では落ちる例が105レースある。これを勝ち組番へ合わせて全て追加することはしていない。',
'- 今回は構成・配置の校正。実績率の推定や100点の自信度を、実測的中確率へ統計的に較正したものではない。',
'- オッズによる購入判定・配分・払戻を比較していないため、回収率と収益性は不明。別月での再現性も未確認。',
'- 歴史データからの再計算であり、当時出走前に保存した予想の運用再現ではない。欠損補完の公開資料は2026-11-04時点の取得資料。','',
'## 添付ファイル','',
'全レースCSV、条件別比較、主軸の印と実着順、入力監査、出典URLと取得内容のハッシュ、4条件の実績・印・旧買い目を含む再計算入力、新旧差分を収録した。ソースコードはサイトの版管理されたリポジトリを参照。旧基準コミットは '+freeze['sourceBaseline']+'。','']
(dest/'校正レポート.md').write_text('\n'.join(lines))
(dest/'replay-inputs.jsonl').write_text((out/'final-input-baseline/baseline.jsonl').read_text())
(dest/'replay-before-after.jsonl').write_text('\n'.join(json.dumps(r,ensure_ascii=False) for r in evaluated)+'\n')
with zipfile.ZipFile(out.parent/'haruq_calibration_202602.zip','w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 for p in sorted(dest.iterdir()):z.write(p,p.name)
print(json.dumps({'races':len(baseline),'summary':summary['whole'],'zipBytes':(out.parent/'haruq_calibration_202602.zip').stat().st_size},ensure_ascii=False))
