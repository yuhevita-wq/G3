import type {Race} from '@/lib/bank';
import type {SevenMarket,VehicleTicket} from '@/lib/seven-markets';
import model from '@/lib/wide-dokan/veto-model.json';
import {vetoFeatures} from '@/lib/wide-dokan/veto-features';

type VetoKind=keyof typeof model.markets;
const count=(value:number)=>value.toLocaleString('ja-JP');
const pct=(value:number)=>(value*100).toFixed(2)+'%';

export default function LearnedVetoPanel({kind,race,tickets,market,expanded}:{
 kind:VetoKind;race:Race;tickets:VehicleTicket[];market?:SevenMarket;expanded:boolean;
}){
 const fitted=model.markets[kind];
 const features=!expanded&&market&&market.phase!=='unknown'
  ?vetoFeatures(race,tickets,tickets.map(ticket=>market.quotes[ticket.key]))
  :null;
 const score=features?.reduce((sum,value,index)=>sum+
  fitted.coef[index]*(value-fitted.mean[index])/fitted.scale[index],fitted.intercept);
 const loss=score!==undefined&&Number.isFinite(score)?1/(1+Math.exp(-score)):null;
 const assessment=expanded?'同ライン追加オフで判定します。':
  loss===null?'買い目全点のオッズと価格時点が確認できると判定します。':
  (loss>fitted.cutoff?'見送り候補':'見送り条件に該当せず')+' ／ 推定赤字確率 '+pct(loss);
 const rows=[
  ['全件購入',fitted.baseline],
  ['学習した条件で見送り',fitted.kept],
  ['合成オッズだけで同程度まで絞る',fitted.oddsOnly],
  [`合成${fitted.combined.floor}倍以上`,fitted.combined.baseline],
  [`合成${fitted.combined.floor}倍以上＋学習した見送り`,fitted.combined.kept],
 ] as const;
 return <details className="filter-card">
  <summary><strong>機械学習の見送り判定（実験）</strong></summary>
  <p aria-live="polite">{assessment}{loss!==null&&market?.phase==='final'&&'（確定オッズによる事後判定）'}</p>
  <p>2026年4〜6月の確定オッズで検証した参考判定です。</p>
  <div className="table-wrap"><table>
   <thead><tr><th>条件</th><th>購入R</th><th>回収率</th><th>収支</th></tr></thead>
   <tbody>{rows.map(([label,row])=><tr key={label}><td>{label}</td><td>{count(row.n)}</td><td>{pct(row.roi)}</td><td>{count(row.net)}円</td></tr>)}</tbody>
  </table></div>
 </details>;
}
