import json,pathlib,shutil
root=pathlib.Path('/workspace/work/laboq-v9');repo=pathlib.Path(__file__).resolve().parents[2];d=json.load(open(root/'checks/price-conditioned-calibration.json'));s=d['stats']['evaluation']
section='''## 価格選別後の確率較正：購入価値の検証は不成立

モデルを1〜2月で学習し3月で較正しても、価格と券種で候補を選別した後の母集団で、その確率が妥当とは限りません。この点を選択済みモデルの5〜6月で追加診断しました。買い目の条件や組番をこの診断後に変更していません。

| 指標 | 5〜6月の実測・診断 |
| --- | --- |
'''
values=[('選別後の点数',str(s['points'])),('モデルの確率合計（的中相当）',f"{s['sumPrediction']:.2f}"),('試行で用いた確率下限の合計（的中相当）',f"{s['sumLowerBound']:.2f}"),('実際の的中組番',str(s['hits'])),('モデルの平均確率',f"{100*s['meanPrediction']:.3f}%"),('試行下限の平均',f"{100*s['meanLowerBound']:.3f}%"),('実際の的中組番率',f"{100*s['observedRate']:.3f}%"),('Brierスコア（選別後・点単位）',f"{s['brier']:.6f}")]
section+='\n'.join('| '+a+' | '+b+' |' for a,b in values)+'\n\n'
section+='**価格選別後は確率を過大推定しています。試行の下限を、選別後の正しい確率下限と解釈できません。したがって「確率×オッズ」のスコアで購入価値が実証されたとは扱えません。** 印が捉えられる事象と、その事象を割安に購入できることを分離して検証した結果です。実収支109.00%だけでは、この較正不成立を解消できません。V9は研究・全券種表示・固定記録として公開し、実購入の推奨から除外します。\n\n'
for relative in ['docs/laboq-v9/REPORT.md','public/research/v9/report.md']:
 p=repo/relative;text=p.read_text();
 if '## 価格選別後の確率較正：' not in text:text=text.replace('## 全探索・独立照合・不採用試行',section+'## 全探索・独立照合・不採用試行')
 p.write_text(text)
summary=repo/'public/research/v9/summary.json';data=json.load(open(summary));data['priceConditionedCalibration']=d;summary.write_text(json.dumps(data,ensure_ascii=False))
for f in ['price-conditioned-calibration.json','application-portfolio-match.json']:
 shutil.copy(root/'checks'/f,repo/'docs/laboq-v9'/f)
print('Added price-conditioned calibration failure and application matching proof')
