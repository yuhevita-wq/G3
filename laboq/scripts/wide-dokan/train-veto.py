import argparse
import json
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.preprocessing import StandardScaler

parser = argparse.ArgumentParser()
parser.add_argument('replay', type=Path)
parser.add_argument('report', type=Path)
parser.add_argument('model', type=Path)
args = parser.parse_args()
with args.replay.open() as replay:
    rows = [json.loads(line) for line in replay]
result = {}
for kind in ('exacta', 'quinella'):
    race = [r for r in rows if r['kind'] == kind]
    dates = np.array([r['date'] for r in race])
    train = dates < '2026-01-01'
    validation = (dates >= '2026-01-01') & (dates < '2026-04-01')
    test = dates >= '2026-04-01'
    quote = np.array([r['price'] for r in race])
    data = np.array([r['features'] for r in race])
    stake = np.array([r['stake'] for r in race])
    paid = np.array([r['paid'] for r in race])
    net = paid - stake
    loss = net < 0
    hit = np.array([r['hit'] for r in race])
    scaler = StandardScaler().fit(data[train])
    z = scaler.transform(data)
    logit = LogisticRegression(C=0.5).fit(z[train], loss[train])
    clf = HistGradientBoostingClassifier(max_iter=90, learning_rate=0.06, max_leaf_nodes=12,
                                         min_samples_leaf=100, l2_regularization=3,
                                         random_state=17).fit(data[train], loss[train])
    downside = HistGradientBoostingRegressor(max_iter=90, learning_rate=0.06, max_leaf_nodes=12,
                                           min_samples_leaf=100, l2_regularization=3,
                                         random_state=17).fit(
                                                data[train], np.maximum(0, -net[train])/stake[train])
    scores = {'logit': logit.predict_proba(z)[:,1],
              'boosted': clf.predict_proba(data)[:,1],
              'downside': downside.predict(data),
              'price_only': data[:,0]}
    def summarize(mask):
        s = int(stake[mask].sum())
        p = int(paid[mask].sum())
        return dict(n=int(mask.sum()), losses=int(loss[mask].sum()), hits=int(hit[mask].sum()),
                    stake=s, paid=p, net=p-s, roi=p/s if s else None,
                    roi_without_top=(p-int(paid[mask].max()))/s if s else None)
    def joint(mask, allowed):
        take = mask & allowed
        reject = mask & ~allowed
        return {'keep': summarize(take), 'remove': summarize(reject)}
    def evaluate(mask):
        comparisons = []
        for name,score in scores.items():
            for retained in [0.9,0.8,0.7]:
                cut = float(np.quantile(score[validation & mask], retained))
                stats = joint(validation & mask, score<=cut)
                comparisons.append(dict(name=name, retained=retained, cutoff=cut, validation=stats,
                                        test=joint(test & mask, score<=cut)))
        chosen = max((x for x in comparisons if x['name']!='price_only'),
                     key=lambda x:x['validation']['keep']['roi'])
        score = scores[chosen['name']]
        # The price-only control is fitted on the same validation population, at the chosen coverage.
        benchmark = next(x for x in comparisons if x['name']=='price_only' and x['retained']==chosen['retained'])
        monthly = {month:joint(test & mask & np.char.startswith(dates,month),score<=chosen['cutoff'])
                   for month in ('2026-04','2026-05','2026-06')}
        return dict(chosen=chosen, benchmark=benchmark, monthly=monthly, comparisons=comparisons,
                    baseline={'validation':summarize(validation & mask),'test':summarize(test & mask)})
    values = dict(train=summarize(train), model_metrics={
        name:dict(auc=roc_auc_score(loss[test], score[test]),
                  **({'brier':brier_score_loss(loss[test], score[test])} if name in ('logit','boosted') else {}))
        for name,score in scores.items()
    }, coefficients=dict(coef=logit.coef_[0].tolist(),intercept=float(logit.intercept_[0]),
                         mean=scaler.mean_.tolist(),scale=scaler.scale_.tolist()), all=evaluate(quote>0))
    floors=[0,2,3,4,5,6,8]
    floor=max((p for p in floors if (validation & (quote>=p)).sum()>=300),
              key=lambda p:summarize(validation & (quote>=p))['roi'])
    gate = values['all']['chosen']
    values['odds_floor'] = dict(
        floor=floor, **evaluate(quote>=floor),
        same_veto=joint(test & (quote>=floor), scores[gate['name']]<=gate['cutoff']))

    result[kind] = values
args.report.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n')
export = dict(trainedThrough='2025-12-31', tunedThrough='2026-03-31',
              assessedThrough='2026-06-30', markets={})
for kind, values in result.items():
    cfg = values['all']
    chosen = cfg['chosen']
    if chosen['name'] != 'logit':
        raise ValueError('The selected classifier needs a matching site implementation')
    export['markets'][kind] = dict(cutoff=chosen['cutoff'], **values['coefficients'],
                                   baseline=cfg['baseline']['test'],
                                   kept=chosen['test']['keep'], skipped=chosen['test']['remove'],
                                   oddsOnly=cfg['benchmark']['test']['keep'],
                                   combined=dict(floor=values['odds_floor']['floor'],
                                                 baseline=values['odds_floor']['baseline']['test'],
                                                 kept=values['odds_floor']['same_veto']['keep']))

args.model.write_text(json.dumps(export, ensure_ascii=False, indent=2)+'\n')
for kind,values in result.items():
    print(kind, 'train',values['train']['n'], 'metrics',values['model_metrics'])
    for config in ('all','odds_floor'):
        c=values[config]
        print(config, c.get('floor'), c['baseline'], c['chosen'], c['benchmark']['test'])
        print('monthly',[(a,b['keep']['roi']) for a,b in c['monthly'].items()])
