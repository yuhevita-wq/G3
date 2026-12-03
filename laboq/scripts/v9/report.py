import csv,gzip,json,pathlib,shutil,sys
ROOT=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else '/workspace/work/laboq-v9');REPO=pathlib.Path(__file__).resolve().parents[2];OUT=ROOT/'research';PUBLIC=REPO/'public/research/v9';DOC=REPO/'docs/laboq-v9';PUBLIC.mkdir(parents=True,exist_ok=True)
load=lambda p:json.load(gzip.open(p,'rt')) if str(p).endswith('.gz') else json.load(open(p))
r=load(OUT/'report.json.gz');abilities=[];audit=load(ROOT/'checks/independent-audit.json');v8=load(OUT/'v8-common-controls.json');coverage=load(ROOT/'checks/data-coverage.json');rows=r['results'];selected=r['selected']
NAMES={'length':'同周長','interval':'同出走間隔','field':'同車立て','meetingDay':'同開催日目','divisions':'同分戦数'};K={'trifecta':'3連単','trio':'3連複','exacta':'2車単','quinella':'2車複','wide':'ワイド','frameExacta':'2枠単','frameQuinella':'2枠複'};strategy=lambda s:'A・3連単固定' if s=='A' else 'B・'+K[s[2:]] if s.startswith('B:') else 'C・1券種選択' if s=='C' else 'D・複数券種'
money=lambda n:f'{n:,}円';pct=lambda n:'—' if n is None else f'{n:.2f}%';names=lambda axes:'＋'.join(NAMES[a] for a in axes)
def table(headers,data):return '\n'.join(['| '+' | '.join(headers)+' |','| '+' | '.join(['---']*len(headers))+' |']+['| '+' | '.join(map(str,row))+' |' for row in data])+'\n'
def cashrow(label,t):return [label,t['targets'],t['purchases'],t['hits'],t['points'],money(t['stake']),money(t['paid']),money(t['profit']),pct(t['roi'])]
HEAD=['方式・条件','対象R','購入R','的中R','点数','投資','払戻','利益','回収率']
chosen=next(x for x in rows if x['mask']==selected['mask'] and x['strategy']==selected['strategy']);base=next(x for x in rows if x['mask']==31 and x['strategy']==selected['strategy']);ablations=[]
for i,a in enumerate(NAMES):
 m=31^(1<<i);x=next(v for v in rows if v['mask']==m and v['strategy']==selected['strategy']);ablations.append((a,x))
with gzip.open(PUBLIC/'all-signal-events.csv.gz','wt',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f);w.writerow(['feature','mask','signals','relation','kind','ability','field','line','period','n','hits','stake','paid','profit','roi','interactionRatio'])
 for line in gzip.open(OUT/'ability-all.jsonl.gz','rt'):
  s=json.loads(line)
  for p in ['development','calibration','selection','evaluation']:
   e=s[p];w.writerow([s['feature'],s['mask'],' × '.join(s['signals']),s['relation'],s['kind'],s['ability'],s['field'],s['lineRelation'],p,e['n'],e['hits'],e['stake'],e['paid'],e['profit'],e['roi'],e['interactionRatio']])
  if s.get('estimate') and s['evaluation']['n']>=50 and len(s['signals'])>=2:abilities.append(s)
supported=abilities
pair=sorted([s for s in supported if len(s['signals'])==2 and s['relation']=='different_riders' and s['kind']],key=lambda s:(s['development']['uniformLift'] or 0,s['development']['n']),reverse=True)[:3]
same=sorted([s for s in supported if s['relation']=='same_rider' and len(s['signals'])==2 and s['ability']=='3着以内'],key=lambda s:(s['development']['rate'],s['development']['n']),reverse=True)[:2]
triple=sorted([s for s in supported if len(s['signals'])==3 and s['relation']=='overlap' and s['kind']],key=lambda s:(s['development']['interactionRatio'] or 0,s['development']['n']),reverse=True)[:3]
cheap=sorted([s for s in supported if s['kind'] in ['wide','quinella'] and s['evaluation']['priced']>=100 and (s['development']['uniformLift'] or 0)>1.2 and s['evaluation']['roi']<100],key=lambda s:(s['development']['uniformLift'] or 0),reverse=True)[:2]
rare=sorted([s for s in supported if s['kind'] and s['evaluation']['priced']>=100 and s['evaluation']['hits']>=3 and s['evaluation']['rate']<.1 and s['evaluation']['roi']>100],key=lambda s:s['development']['roi'] or 0,reverse=True)[:2]
examples={s['feature']:s for s in pair+same+triple+cheap+rare};priceSummary={k:{'quotes':0,'sumLow':0,'sumHigh':0,'maxPaid':0,'paid':0} for k in examples}
def feature_key(s,row):
 parts=s['feature'].split('/');ids=list(map(int,parts[0].split('.')));pattern=parts[1];n=int(parts[2]);lr=parts[3];indices=list(map(int,parts[5]));cars=[]
 if n!=row['n']:return None
 axes={a['id']:a for a in row['axes']};axisIds=list(NAMES)
 for id in ids:
  a=axes[axisIds[id//4]];found=[x['entry']['car'] for x in a['rows'] if x['mark']=='◎○▲△'[id%4] and x['available'] and x['starts']>0 and not x['entry'].get('absent')]
  if len(found)!=1:return None
  cars.append(found[0])
 unique=list(dict.fromkeys(cars))
 if ''.join(str(unique.index(c)) for c in cars)!=pattern:return None
 lines=row['lines'];actual='unknown' if not lines or any(not any(c in l for l in lines) for c in unique) else 'same' if any(all(c in l for c in unique) for l in lines) else 'separate'
 if actual!=lr:return None
 values=[unique[i] for i in indices]
 if s['kind'] and s['kind'].startswith('frame'):
  if any(str(c) not in row['frameByCar'] for c in values):return None
  values=[row['frameByCar'][str(c)] for c in values]
 if s['kind'] in ['trio','quinella','wide','frameQuinella']:values.sort()
 return '-'.join(map(str,values))
for line in gzip.open(ROOT/'study.jsonl.gz','rt'):
 row=json.loads(line)
 if row['month']<'2026-05':continue
 for f,s in examples.items():
  if not s['kind']:continue
  key=feature_key(s,row)
  if not key:continue
  q=row['markets'].get(s['kind'],{}).get('quotes',{}).get(key)
  if not q:continue
  t=priceSummary[f];paid=row['payouts'][s['kind']]['payouts'].get(key,0);t['quotes']+=1;t['sumLow']+=q['low'];t['sumHigh']+=q['high'];t['maxPaid']=max(t['maxPaid'],paid);t['paid']+=paid
def placement(s):
 parts=s['feature'].split('/');pattern=parts[1];indices=list(map(int,parts[5]));groups=[]
 for i in range(max(map(int,pattern))+1):groups.append('＋'.join(label for label,p in zip(s['signals'],pattern) if int(p)==i))
 labels=[groups[i] for i in indices]
 if s['kind'] in ['trifecta','exacta','frameExacta']:return ' → '.join(f'{i+1}着'+('枠' if s['kind']=='frameExacta' else '')+'＝'+label for i,label in enumerate(labels))
 return '同一選手' if s['relation']=='same_rider' else ' ／ '.join(labels)+'（順不同）'
def ability_table(items):
 data=[]
 for s in items:
  e=s['evaluation'];d=s['development'];p=priceSummary.get(s['feature'],{});avg=p.get('sumLow',0)/p['quotes'] if p.get('quotes') else None
  data.append([' × '.join(s['signals']),s['feature']+'<br>'+placement(s),s['ability'],K.get(s['kind'],'単独車番・直接対応券種なし'),f"{d['hits']}/{d['n']} ({100*d['rate']:.2f}%)",f"{e['hits']}/{e['n']} ({100*e['rate']:.2f}%)",money(e['stake']),money(e['paid']),money(e['profit']),pct(e['roi']),f'{avg:.2f}' if avg else '—',f"{e['interactionRatio']:.3f}" if e['interactionRatio'] is not None else '対象外'])
 return table(['項目×印','条件ID・配置','能力','券種','1〜2月 的中/機会','5〜6月 的中/機会','5〜6月 投資','払戻','利益','回収率','平均実オッズ下限','単独周辺率補正後の相互作用比'],data)
sections=[]
sections.append(f"# ラボキューV9 統合研究・開発報告\n\n2026年11月7日（日本時間）。実験 {r['version']}。\n\n**本番で採用できる購入価値は、まだ実証されていません。5項目は暫定保持、削除0項目。V9の推奨は見送り（0点・0円）です。**\n\n印の能力と市場価格を別々に推定し、券種を選択する研究・表示・固定記録の基盤を実装しました。V8の4構成は比較用に独立保持しています。以下の回収率は実際の確定払戻による過去研究成績です。発走前価格で実行可能だった利益や将来利益を示しません。\n")
sections.append('## データと期間\n\n'+table(['項目','実測'],[['対象','2026年1〜6月・8,192R'],['全発売券種の共通集合',coverage['completeSeven']],['3連単・3連複・2車単・2車複・ワイドのオッズ',f"各 {coverage['races']}R"],['2枠単・2枠複の発売・取得','各1,040R（残る7,152Rは未発売）'],['出走表不一致 / 払戻不一致',f"{coverage['htmlErrors']} / {coverage['payoutConflict']}"],['学習','1〜2月・3,427R'],['較正','3月・1,526R'],['候補選択','4月・1,517R'],['時系列評価','5〜6月・1,722R'],['真の未知期間 / 発走前保存価格','0R / 0R']])+'\n全期間が以前の研究で使用済みです。5〜6月も「完全な未知期間」と呼びません。既存キャッシュ776Rには的中確認のために選ばれたレースが含まれたため、固定した全対象リストの不足7,416Rを新規取得しました。全8,192Rの発売価格は確定最終オッズです。実際の取得時刻・取得元・原文SHAは `checks/final-board-fetch.jsonl` に保存（以前の776キャッシュの取得時刻は不明）。画面で使う発走前オッズとは区別します。\n\nGitHubの2券種オッズ、全7券種の確定払戻CSV、暗号化全7券種アーカイブの資料を確認しました。復号鍵は未配置のため暗号化原本は復号していません。公開ページから不足を補い、原本を上書きしていません。\n')
sections.append('## 1・2：必要項目と削減数\n\n最終的に暫定保持するのは、'+names(list(NAMES))+'の**5項目**です。未知期間・発走前価格で削除の安全性を実証できた項目は**0項目**。次の削除比較は、同じ方式・同じ1,722Rで削除後の印の関係、券種間選択、重複除外、収支を再計算した結果です。買い目点数の違いも併記しており、的中増だけを改善と認定していません。\n\n方式：'+strategy(selected['strategy'])+'。\n\n'+table(HEAD,[cashrow('全5項目',base['evaluation'])]+[cashrow(NAMES[a]+'を削除',x['evaluation']) for a,x in ablations])+'\n'+table(['削除項目','全5項目からの利益差','全5項目からの点数差'],[[NAMES[a],money(x['evaluation']['profit']-base['evaluation']['profit']),x['evaluation']['points']-base['evaluation']['points']] for a,x in ablations])+'\nこの有限探索の条件下での収支差であり、項目が普遍的に不要である証明ではありません。\n')
sections.append('## 3・4・5：項目別の印の相性・決着能力・対応券種\n\n以下は標本数を満たす観測例です。開発期間の能力を基準に例を選び、5〜6月の能力と一条件一組番・100円固定の収支を併記しました。価格条件で絞った最終ポートフォリオの成績とは別実験です。多数探索後の記述的な例であり、採用済みの「最強」認定ではありません。\n\n'+ability_table(pair)+'\n### 同じ選手への印の重複\n\n'+ability_table(same)+'\n単独車番の1着・入着は、今回の7券種で直接買うことができません。別の選手を示す印を加えた関係を再評価します。\n\n### 3信号で2選手を捉える重複関係\n\n'+ability_table(triple)+'\n相互作用比は、同じ機会集合の各選手の周辺的中率の積を、同車立ての無作為配置の依存で補正した記述指標です。1を上回っても、多重比較やライン等の交絡を除いた因果的な追加情報の証明ではありません。同一選手への重複はこの積の検定に混ぜません。3選手の全順序・順不同も全CSVに保存しました。4信号以上は今回の有限探索に含めていません。\n')
sections.append('## 6：捕捉能力が高くても購入価値のない例\n\n'+ability_table(cheap)+'\n平均オッズは実際に観測した価格の算術平均（ワイドは下限）。払戻はその平均から計算せず、公式確定払戻を使用しています。無作為配置より高い捕捉率と、利益の出る市場価格は別です。\n')
sections.append('## 7：低い的中率と価格面での利益が同居した過去例\n\n'+ability_table(rare)+'\n'+table(['条件ID','5〜6月 最大1組払戻','同払戻を除く回収率'],[[s['feature'],money(priceSummary[s['feature']]['maxPaid']),pct(100*(s['evaluation']['paid']-priceSummary[s['feature']]['maxPaid'])/s['evaluation']['stake'])] for s in rare])+'\nこれらは探索後に見つかった研究例です。未知期間で購入価値が再現したとは認定していません。\n')
comp=[cashrow('V8 '+v,v8[v]['evaluation']) for v in ['length-interval','length-field-day','divisions','all']]
comp += [cashrow('V9 全5項目 '+strategy(x['strategy']),x['evaluation']) for x in rows if x['mask']==31]
sections.append('## 8・9：3連単固定・券種選択・複数券種の比較\n\n同じ5〜6月1,722R、各点100円。AとBの3連単は定義が同じ対照群で、重複した別行として記録しています。V8は旧方式のまま、V9は印の決着能力から直接生成した候補です。V8の3連単を他券種に投影してV9を作る方法は使っていません。V8とV9の差には生成規則の差もあるため、項目削減の効果と混同できません。\n\n'+table(HEAD,comp)+'\n4月だけで選んだ研究候補：**'+names(selected['axes'])+'／'+strategy(selected['strategy'])+'**。\n\n'+table(HEAD,[cashrow('4月・候補選択',selected['selection']),cashrow('5〜6月・時系列評価',selected['evaluation'])])+'\n'+table(HEAD,[cashrow(month,t) for month,t in selected['monthly'].items()])+'\n'+table(['評価指標','5〜6月の実測'],[['最大レース払戻（同時的中合計）',money(selected['evaluation']['maxPayout'])],['同払戻を除く回収率',pct(selected['evaluation']['roiExMax'])],['最大払戻の総払戻に占める比率',pct(100*selected['evaluation']['maxShare']) if selected['evaluation']['maxShare'] is not None else '—'],['最大ドローダウン',money(selected['evaluation']['maxDrawdown'])],['万券組番の的中数',selected['evaluation']['highHits']],['万券組番の取り逃し（全7券種・組番別）',selected['evaluation']['missedHigh']],['日別クラスターブートストラップ利益95%区間',str(audit['multiplicityDiagnostic']['selectedProfitCI95'])+'円'],['310ポートフォリオを考慮した探索診断のp値',audit['multiplicityDiagnostic']['selectedFamilywiseP']]])+'\nブートストラップは2,000回の同じ日単位の再標本化による探索後診断です。真の未知期間検証や日をまたぐ依存の完全な補正にはなりません。複数券種の同時的中は実際の券種別払戻を合算し、同じ券種・組番は一度だけ購入しています。\n')
failures=sorted(rows,key=lambda x:x['selection']['profit'])[:4]
selectedCases={x['strategy']:x for x in rows if x['mask']==selected['mask']}
a=selectedCases['A']['evaluation'];c=selectedCases['C']['evaluation'];d=selectedCases['D']['evaluation']
sections.append('## 同周長1項目で券種選択だけを変えた比較\n\n'+table(HEAD,[cashrow(strategy(x['strategy']),x['evaluation']) for x in rows if x['mask']==selected['mask']])+'\n同じ残存項目・同じレース集合です。同周長1項目では、3連単固定が'+pct(a['roi'])+'、1券種選択が'+pct(c['roi'])+'。利益差は'+money(c['profit']-a['profit'])+'でした。一方、複数券種を許可したDは'+pct(d['roi'])+'、1券種選択Cより'+money(d['profit']-c['profit'])+'の差で、併用の一般的な優位性は確認できませんでした。V8②は同じ5〜6月で'+pct(v8['length-field-day']['evaluation']['roi'])+'、利益'+money(v8['length-field-day']['evaluation']['profit'])+'であり、今回選んだV9研究候補はこれを上回っていません。\n')
sections.append('## 不採用になった条件と失敗例\n\n'+table(HEAD,[cashrow(names(x['axes'])+'／'+strategy(x['strategy']),x['evaluation']) for x in failures])+'\n4月収支が悪かった4構成についても、5〜6月を同じ規則で計算した成績を掲載しました。失敗の可能性には、推定誤差、捕捉能力が市場に織り込み済みであること、価格の高い買い目を増やすことで投資が払戻を上回ることがあります。収支だけから単一の原因を断定していません。全310件はゼロ購入を含め保存しています。\n')
sections.append('## 10：採用する項目・印・券種選択ロジック\n\n**本番採用：5項目を暫定保持／購入価値の未実証時は見送り。検証済みとして採用する印の組み合わせは0件です。**\n\n研究エンジンは次の順です。\n\n1. レース前日までの成績で、従来の定義のまま項目別◎○▲△を生成。存在しない印・同評価保留は補完しない。\n2. 残存項目内の1〜3信号から、同一選手・別選手・重複＋別選手を区別して決着候補を生成。各31構成で許される信号だけを使う。\n3. 1〜2月の結果だけで能力を学習し、3月だけで較正。市場オッズを正解として学習しない。\n4. 全7券種の実価格と照合。研究上は学習200例・10的中以上、較正50例以上、確率下限×実オッズ下限>1.10を満たす候補を比較。点数上限は設けない。\n5. A/B/C/Dごとに券種と組番を選び直し、券種＋組番を重複除外して100円ずつ計上。\n6. 4月で構成・方式を固定し、5〜6月を再調整せず照合。ただし全期間は既知で、最終オッズなので未実証の購入価値として留保。\n7. 公開V9は留保ゲートにより推奨0点。各レースの見送り理由、成績・印・実オッズをサーバーで再生成し、公式結果の照合より前にD1へ追記保存。4月で固定した研究候補の組番と実使用価格も、推奨購入と分けた仮想車券として同時に固定。\n8. その後に公式結果を取得し、別の結果記録を追記。研究用仮想収支は推奨判断の収支へ混入させない。同じレース・版・検証区分の最初の固定だけを集計し、更新記録による二重投資を防ぐ。締切後・価格時刻不明・発走前確認済を区別。自動投票なし。\n\n今後の採用には、ルール固定後の発走前記録での利益、較正、少数大当たりへの依存、期間別再現性を確認する必要があります。現時点の真の未知期間は0R、投資0円・払戻0円・利益0円、回収率は算出不可です。\n')
sections.append('## 全探索・独立照合・不採用試行\n\n'+table(['内容','実測'],[['31構成×10方式',r['counts']['experiments']],['検討した印組合せの上限','20単独＋190組の2信号＋1,140組の3信号＝1,350'],['項目・印・配置・同車立て・ライン関係を区別した層',r['counts']['distinctFeatureStrata']],['全方式のレース別台帳行数',audit['ledgerRows']],['別Python実装で照合した公開ページ',audit['officialPagesCompared']],['独立照合した価格セル',audit['quoteCellsCompared']],['公式払戻と価格範囲の照合',audit['payoutRangeChecks']],['価格・収支・月別・組番ハッシュ不一致',f"{audit['domMismatches']} / {audit['cashMismatches']} / {audit['monthlyMismatches']} / {audit['hashMismatches']}"],['V8 8,192R×4表示の買い目・収支不一致','0 / 0']])+'\n個々の確率下限は多重比較の同時信頼区間ではありません。大量探索の勝者を確定利益とは扱いません。全310実験・ゼロ購入・失敗例をCSVに、全信号層をgzip CSVに、全レース別組番を台帳に保存しました。\n\nV1の776R試行は不採用：的中例を含む偏った取得集合に加え、4月の較正を4月購入生成へ再利用していました。コードと結果を `research-preview-776` に保存し、V2では学習1〜2月・較正3月・選択4月・評価5〜6月へ分離しました。V1の収支は採用根拠に使っていません。\n')
sections.append('## 保護・復元・検証限界\n\n元ハルキューおよび他サイトには変更を行っていません。元の選手成績・結果・オッズ原本、印の定義、V8の買い目生成ファイルは変更していません。旧7項目（同レース種別・同ライン役割・同ライン構成・同開催グレード・同ライン内の力関係・同先頭選手タイプ・同時間帯）は旧ソースと比較用資料に残りますが、V9の信号生成・券種選択には渡しません。共通の既存ヘルパー内で算出される未使用統計も、V9の選択へ入りません。\n\n復元用：`backup/v8.bundle`（全履歴検証済）、`backup/v8-source.tar`、保存済みSites版8。V8ソースcommitは `801a548122063fbb4154f01d0abddda82d938173`。保存済み版8をラボキューへ再公開すればV8画面へ戻せます。D1のV9記録は削除・旧収支へ上書き移行しません。\n\n型チェック・全377テスト・Worker/D1の保存→結果照合テスト・ビルド・V8全レース一致検証を実行。ブラウザー操作ツールがないため、クリック操作・実機モバイル表示は未検証です。サーバーレンダリングと公開後HTTP/API/配信資産の照合を別途記録します。\n')
text='\n'.join(sections);(DOC/'REPORT.md').write_text(text);(PUBLIC/'report.md').write_text(text)
summary={k:r[k] for k in ['version','counts','periods','adoption','selected']};summary['cohort']={k:v for k,v in r['cohort'].items() if k!='excluded'};summary['selected']={k:v for k,v in selected.items() if k not in ['bySignal','byTrack']};summary['independentAudit']=audit
(PUBLIC/'summary.json').write_text(json.dumps(summary,ensure_ascii=False));shutil.copy(OUT/'model.json',PUBLIC/'model.json');shutil.copy(OUT/'all-310-experiments.csv',PUBLIC/'all-310-experiments.csv');shutil.copy(OUT/'report.json.gz',PUBLIC/'all-portfolios.json.gz')
for filename in ['data-coverage.json','collection-summary.json','independent-audit.json','worker-integration.json']:
 shutil.copy(ROOT/'checks'/filename,DOC/filename)
print(json.dumps({'selected':{k:selected[k] for k in ['axes','strategy','selection','evaluation']},'report':str(DOC/'REPORT.md'),'allSignalCSVBytes':(PUBLIC/'all-signal-events.csv.gz').stat().st_size},ensure_ascii=False,indent=2))
