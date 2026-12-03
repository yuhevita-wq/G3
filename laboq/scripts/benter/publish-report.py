"""Export the fixed experiment, including losses and calibration diagnostics."""
import pathlib,json,gzip,csv,shutil,hashlib,math
import numpy as np
root=pathlib.Path('/workspace/work/laboq-benter-20261108');out=pathlib.Path('public/research/benter');out.mkdir(parents=True,exist_ok=True);r=json.load(open(root/'report.json'));model=json.load(open(root/'model.json'))
def csvwrite(name,rows):
 rows=list(rows)
 with open(out/name,'w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
small={k:v for k,v in r.items() if k not in ['stats','calibration','riderCalibration','dailyLogLoss']};small['stats']={k:{a:b for a,b in v.items() if a!='days'} for k,v in r['stats'].items()};(out/'report.json').write_text(json.dumps(small));(out/'full-report.json.gz').write_bytes(gzip.compress(json.dumps(r).encode()));shutil.copy(root/'model.json',out/'model.json');shutil.copy(root/'ledger.jsonl.gz',out/'ledger.jsonl.gz')
csvwrite('all-strategies.csv',({'model':k.split('/')[0],'scope':k.split('/')[1],'cohort':k.split('/')[2],'period':k.split('/')[3],**{a:b for a,b in v.items() if a not in ['days','kinds']}} for k,v in r['stats'].items()))
for name,key in [('selected-calibration.csv','calibration'),('rider-calibration.csv','riderCalibration')]:csvwrite(name,({'group':k,**{a:b for a,b in v.items() if a!='days'}} for k,v in r[key].items()))
# Fixed day-block bootstrap describes uncertainty, never selects parameters.
dates=[d for d in sorted(r['dailyLogLoss']) if d>='2026-05-01'];counts={d:0 for d in dates}
with gzip.open(root/'prepared.jsonl.gz','rt') as f:
 for line in f:
  x=json.loads(line)
  if x['date'] in counts and all(x['ratable']):counts[x['date']]+=1
rng=np.random.default_rng(1994);index=rng.integers(0,len(dates),(10000,len(dates)));den=np.array([counts[d] for d in dates]);bootstrap={}
for base in ['market','calibratedMarket']:
 delta=np.array([r['dailyLogLoss'][d][base]-r['dailyLogLoss'][d]['joint'] for d in dates]);b=delta[index].sum(1)/den[index].sum(1);bootstrap[base]={'races':int(den.sum()),'days':len(dates),'meanLogLikelihoodGainPerRace':float(delta.sum()/den.sum()),'dayBlockBootstrap95':list(np.quantile(b,[.025,.975])),'replicates':10000,'seed':1994}
(out/'market-comparison.json').write_text(json.dumps(bootstrap,indent=2))
for name in ['PROTOCOL.md','KELLY_PROTOCOL.md']:shutil.copy(root/name,out/name)
for name in ['preparation.json','fit-frozen.json','features-match.json','independent-audit.json','probability-vectors-independent.json','kelly-independent.json','worker-integration.json','kelly-cash-independent.json']:
 shutil.copy(root/'checks'/name,out/name)
if (root/'checks/kelly-evaluation.json').exists():
 shutil.copy(root/'checks/kelly-evaluation.json',out/'kelly-evaluation.json');shutil.copy(root/'kelly-ledger.jsonl.gz',out/'kelly-ledger.jsonl.gz')
labels={'joint':'競輪同時分布型','rider':'論文型（1着統合）','fundamental':'独自情報のみ','market':'市場のみ','calibratedMarket':'市場較正のみ'}
lines=['# ベンター1994論文の競輪再現・ラボキュー実装報告（2026-11-08）','',
'ハルキュー現行75版の4項目・印・統合判断・元買い目を変更せず、その後段へ独自確率／市場統合／全7券種評価／分数Kellyを追加した。実装は完了したが、利益は実証できなかった。プラス候補がないときも、最高値の参考組番を負の理論値とともに表示する。購入判断は利用者が行う。','',
'## 原論文と競輪への対応','',
'William Benter (1994), *Computer Based Horse Race Handicapping and Wagering Systems: A Report*, pp183–198。[原論文PDF](https://gwern.net/doc/statistics/decision/1994-benter.pdf)／[DOI](https://doi.org/10.1142/9789812819192_0019)。公開された原論文を通読し、式7〜9と疑似R²を画像でも確認した。ライブラリー内の版はアクセスできず、同じ版かは未確認。PDFは再配布せず、SHA256のみ保存：`63f88205b1009f1c753a9d96139c2fcba935537480602eb1ab758bc2ec0a223c`。','',
'- 独自モデル f：元ハルキュー4項目の項目別◎○▲△・欠損・出走数・勝率／連対率／2〜3着率、元買い目の各着順への所属を39特徴へ変換。多項ロジットで選手間の1着確率を計算。オッズと当該レースの結果は特徴に含めない。元の印を再定義する処理ではない。',
'- 市場 q：競輪に単勝市場がないため、全有効3連単の実オッズの逆数を正規化した決着分布を使用する。1着周辺確率を論文型の市場確率へ使う。これは競輪への適応である。3連単価格が1組でも欠ければ市場統合を生成しない。',
'- 論文型：c_i ∝ f_i^α q_i^β。1着確率を統合し、式7〜9の条件付き2着・3着補正を競輪データで推定する。競馬のγ=.81、δ=.65は流用しない。',
'- 競輪同時分布型：同じ対数統合を3連単決着全体へ適用する明示的拡張。c_ijk ∝ F_ijk^α Q_ijk^β。論文そのものの1着モデルと区別し、両方を画面に残す。',
'- 同じ決着分布を全7券種へ投影する。ワイドは3組同時的中するので周辺確率の総和は3。枠は実際の枠対応を使用する。各車券の評価はその券種自身の実オッズで行い、ワイドは下限を主基準に上限も別表示する。',
'- 買い目評価範囲は「ハルキュー由来」と「全発売組番」を明確に分離。前者の3連単は元ハルキュー買い目そのもの、他6券種は既存の難度を下げる変換。後者は発売済み全組番。券種・組番で重複除外する。',
'- 分数Kellyは全決着×複数券種の同時払戻を使う共同の期待対数成長率最適化。単独Kellyの足し算はしない。1/3配分・100円切捨て。売上総額がないため、自分の投資が価格を動かさない近似であり、市場インパクト込みの完全再現とはいえない。','',
'## 時系列と照合','',
'対象は2026年1〜6月8,192R。欠けた出走成績を持つ65Rは学習から除外し、統合推定時は市場補完と明示する。共通評価母集団は全モデルの独自情報があるレース。運用母集団は補完を含む全レース。未発売枠券は購入しない。保存集合に同着はないが、実システムでは公式の全払戻・返還・未確定を区別する。','',
'独自モデル学習：1〜2月3,376R。固定した独自モデルの学習外推定で統合学習：3月1,521R。4月は診断、5〜6月は時系列評価。全期間は既に研究済みの既知期間であり、完全な未知期間とは呼ばない。価格は過去の確定オッズなので、発走前に実行できた利益の証明ではない。評価後の係数・条件変更なし。5モデル×2範囲＝10方式を事前登録し、失敗もすべて保存した。',
'本番エンジンと独立Python/NumPy実装で8,192R・32,390件のレース別組番と投資・公式払戻を一致確認。39特徴の全8,192R一致、64レース×5モデルの確率を1e-11以内で一致確認。共同Kellyは7車・9車の4例を別のSciPy最適化とKKT条件で確認した。','',
'## 固定した推定係数','',f"- 独自着順補正：γ={model['fundamentalRank']['gamma']:.8f}、δ={model['fundamentalRank']['delta']:.8f}",f"- 論文型：α={model['riderCombination']['alpha']:.8f}、β={model['riderCombination']['beta']:.8f}、γ={model['riderCombination']['gamma']:.8f}、δ={model['riderCombination']['delta']:.8f}",f"- 同時分布型：α={model['jointCombination']['alpha']:.8f}、β={model['jointCombination']['beta']:.8f}",f"- 市場のみ温度較正：{model['marketTemperature']:.8f}",
'係数は線形の混合割合ではない。独自情報の係数は小さく、独自情報を強くするための手動調整は行っていない。','',
'## 5〜6月・共通1,715R、各点100円、全プラス候補','',
'「全プラス候補」はモデル確率×実オッズ>1の車券。全マイナス時に画面に出す最高値の参考組番はこの購入戦略には含めない。「理論利益最大の券種」「理論回収率最大の1点」は別の表示機能であり、この表の検証成績を流用しない。','',
'|確率モデル|範囲|購入R|的中R|点数|投資円|公式払戻円|利益円|実回収率|理論回収率|最大払戻除外|','|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for mode in labels:
 for scope in ['haruq','full']:
  s=r['stats'][f'{mode}/{scope}/common/evaluation'];lines.append(f"|{labels[mode]}|{'元買い目由来' if scope=='haruq' else '全発売組番'}|{s['purchases']:,}|{s['hits']:,}|{s['points']:,}|{s['stake']:,}|{s['paid']:,}|{s['profit']:+,}|{s['roi']:.2f}%|{s['theoreticalRoi']:.2f}%|{s['roiExMax']:.2f}%|")
lines+=['','全10方式が損失。的中Rは1レースで複数券種が当たっても1R。最大払戻除外は最大の1レース全券種払戻を除外した回収率。月別・券種別・運用母集団1,722R・日単位の最大ドローダウンはCSV／JSONを参照。点数が増えるだけで優位性とはしない。','','## 予測力と価格選別後の較正','','|モデル|1,715R平均対数損失（小さいほど良い）|疑似R²|','|---|---:|---:|']
for mode in labels:
 s=r['likelihood'][mode+'/evaluation'];lines.append(f"|{labels[mode]}|{s['logLoss']:.8f}|{s['pseudoR2']:.8f}|")
lines+=['','同時分布型は生の市場確率より対数損失が悪い。温度だけの市場較正と比べた差も小さい。原論文の追加情報の判定を、単なる回収率順位で置き換えていない。独自予測が市場を上回る部分集合と下回る部分集合、および価格選別後の車券について確率帯別の予測値と実測頻度を別CSVへ保存した。理論回収率が100%を超えても実回収率が低く、価格選別後の購入価値は未実証。日単位ブートストラップの差の区間もmarket-comparison.jsonに保存。','','## 保存と復元','','予想固定APIはサーバーで元ハルキューを再生成し、モデル本体・ハッシュ、元印、買い目、取得時刻付きの実価格を結果取得前に固定する。モデル／範囲／目的を別versionとして保存し、旧方式の記録を混ぜない。結果照合は後で公式払戻を追記する。事前固定と発走後研究を別集計する。配分額は参考計算で、100円記録を勝手に上書きしない。','','更新前ラボキュー保存版13（commit e15a2d6c44b37b4f83b943ded113c6814cd8a26b）を保持。Git bundleを独立保存。公開復元は既存の保存版13を再デプロイする。旧研究成果・原本データ・元ハルキューサイトを削除・変更しない。','','## 再現方法・成果物','','`scripts/benter/prepare.py` → `fit.py` → `evaluate.mjs` → `audit.py`。`export-checks.mjs`と`vector-audit.py`で確率、`kelly-audit.py`で別最適化、`worker-check.mjs`でD1保存・本人分離・結果未参照・集計を照合。独自モデルを固定後の学習外確率で統合係数を学習する。再計算して条件変更する場合は別実験にする。','','[全方式・全期間CSV](all-strategies.csv)／[完全報告JSON](full-report.json.gz)／[レース別買い目・公式収支](ledger.jsonl.gz)／[価格選別後較正](selected-calibration.csv)／[論文型の市場差別較正](rider-calibration.csv)／[独立照合](independent-audit.json)／[原確率照合](probability-vectors-independent.json)／[D1保存照合](worker-integration.json)。','']
if (out/'kelly-evaluation.json').exists():
 k=json.load(open(out/'kelly-evaluation.json'));lines+=['## 分数Kellyの別実験','','各レースの仮想資金を10万円へリセットし、固定1/3・100円切捨て。複利運用実績ではない。収束失敗は記録し、最適配分として購入しない。確率係数の変更なし。','','|範囲|対象R|購入R|投資円|公式払戻円|利益円|回収率|最大払戻除外|最大払戻依存|収束失敗R|','|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
 for scope in ['haruq','full']:
  s=k['totals'][scope];lines.append(f"|{scope}|{s['targets']:,}|{s['purchases']:,}|{s['stake']:,}|{s['paid']:,}|{s['profit']:+,}|{s['roi']:.2f}%|{s['roiExMax']:.2f}%|{100*s['maxPayoutShare']:.2f}%|{s['unconverged']}|")
 lines+=['','[配分全記録](kelly-ledger.jsonl.gz)／[条件と集計](kelly-evaluation.json)。市場インパクトや発走時刻順の資金拘束は未再現。全発売組番では108.74%だが、5月86.20%／6月120.95%と期間差があり、153Rの数値最適化未収束もある。独自情報の優位性・購入価値が実証されたとは判定しない。モデル確率の較正誤差をKelly最適化が解消するわけではない。']
(out/'report.md').write_text('\n'.join(lines));doc=pathlib.Path('docs/benter');doc.mkdir(parents=True,exist_ok=True)
for name in ['PROTOCOL.md','KELLY_PROTOCOL.md','report.md','independent-audit.json','probability-vectors-independent.json','kelly-independent.json','worker-integration.json','market-comparison.json']:shutil.copy(out/name,doc/name)
files={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in out.iterdir() if p.is_file() and p.name!='manifest.json'};(out/'manifest.json').write_text(json.dumps({'version':model['version'],'files':files,'paperPdfSha256':'63f88205b1009f1c753a9d96139c2fcba935537480602eb1ab758bc2ec0a223c'},indent=2));print(json.dumps({'assets':len(files),'marketComparison':bootstrap}))
