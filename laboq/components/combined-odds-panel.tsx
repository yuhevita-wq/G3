'use client';
import {combinedOdds} from '@/lib/combined-odds';
import type {Ticket} from '@/lib/reference-tickets';
import type {Entry} from '@/lib/bank';
import {assessPurchase} from '@/lib/purchase-assessment';
import {referenceOddsBand,REFERENCE_EVIDENCE} from '@/lib/reference-odds-band';

const yen=(n:number)=>`${n.toLocaleString('ja-JP')}円`;
export default function CombinedOddsPanel({tickets,odds,unit='100',onUnitChange,compact=false,entries,recommendationPending=false,showReferenceEvidence=false}:{tickets:Ticket[];odds:Record<string,number>;unit?:string;onUnitChange?:(value:string)=>void;compact?:boolean;entries?:Entry[];recommendationPending?:boolean;showReferenceEvidence?:boolean}){
 const result=combinedOdds(tickets,odds,Number(unit));
 const assessment=!compact&&entries?assessPurchase(entries,tickets,result,recommendationPending):null;
 const reference=!compact&&entries?referenceOddsBand(entries,tickets,result,recommendationPending):null;
 const evidence=showReferenceEvidence&&reference?REFERENCE_EVIDENCE[reference.fieldSize as 7|9]:null;
 return <div className={`combined-odds${compact?' compact':''}`} aria-label={compact?'この形の合成オッズ':'買い目全体の合成オッズ'}>
  <div className="combined-odds-value"><span>合成オッズ</span><strong>{result.synthetic===null?'—':`約${result.synthetic.toFixed(2)}倍`}</strong><small>{result.count}点・重複除外 ／ オッズ取得 {result.priced}/{result.count}組</small></div>
  {assessment&&<details className="purchase-assessment">
   <summary>購入前の収支条件を確認</summary>
   <div><span className="assessment-label">収支面</span><span><b>{assessment.condition}</b>{assessment.total!==null&&<small>未的中なら試算額の全額（{yen(assessment.total)}）が損失です。</small>}</span></div>
   <p>表示オッズで1組的中した場合の試算です。実際の的中結果は上の照合欄に表示します。</p>
  </details>}
  {result.status==='empty'&&<p role="status">買い目を選ぶと合成オッズを表示します。</p>}
  {result.status==='incomplete'&&<p role="status">買い目のオッズが{result.missing.length}組未取得のため計算できません。対象の全組番が揃ってから計算します。</p>}
  {result.status==='invalid'&&<p role="status">組番に不正な値があるため計算できません。</p>}
  {!compact&&<>
   {onUnitChange&&<label className="combined-unit">各組番を同額で買う場合の試算：1点 <input aria-label="1点あたりの試算金額" type="number" min="100" step="100" value={unit} onChange={e=>onUnitChange(e.target.value)}/> 円</label>}
   {!result.unitValid&&<p role="status">試算金額は計算可能な範囲の100円単位で入力してください。</p>}
   {result.equal&&<div className="combined-equal"><span>総投資<strong>{yen(result.equal.total)}</strong></span><span>1組的中時の払戻幅<strong>{yen(result.equal.minPayout)} ～ {yen(result.equal.maxPayout)}</strong></span><span>総投資に対する払戻倍率<strong>{result.equal.minMultiple.toFixed(2)} ～ {result.equal.maxMultiple.toFixed(2)}倍</strong></span><span>1組的中時の収支幅<strong>{yen(result.equal.minNet)} ～ {yen(result.equal.maxNet)}</strong></span></div>}
   {reference&&<details className="reference-band-history"><summary>旧合成帯と過去の的中・回収を参考表示</summary><p>{reference.condition}：{reference.position==='inside'?'旧帯内':reference.position==='outside'?'旧帯外':'情報待ち'}。帯内外は購入推奨・非推奨の判定に使用しません。</p>
    {evidence?<><p>標準中心案・各組100円、2026年1〜6月の保存データによる参考比較。現在のレースの的中確率や将来の回収率ではありません。</p><div className="table-wrap"><table><thead><tr><th>過去の区分</th><th>レース／的中</th><th>的中率</th><th>回収率</th></tr></thead><tbody>{(['inside','outside'] as const).map(key=>{const e=evidence[key];return <tr key={key}><td>{key==='inside'?'旧帯内':'旧帯外'}</td><td>{e.races.toLocaleString()}／{e.hits.toLocaleString()}</td><td>{(100*e.hits/e.races).toFixed(1)}%</td><td>{(100*e.returned/e.cost).toFixed(1)}%</td></tr>;})}</tbody></table></div></>:<p>表示中の設定に対応する比較成績は未検証です。</p>}
   </details>}
   <details><summary>合成オッズと同額買いの試算について</summary><p>合成オッズ ＝ 1 ÷（各組番のオッズの逆数の合計）。的中時の払戻がそろうように金額を配分できると仮定した理論値です。100円単位での配分の丸めは含みません。</p><p>各組番を同額で買う場合は、当たる組番によって払戻が異なります。上の投資額・払戻幅・収支幅は、表示オッズで1組だけ的中する場合の試算です。全て外れた場合は総投資額の損失です。</p><p>表示は取得時点のオッズに基づき、発売中は変わります。合成オッズは的中確率や期待回収率ではありません。</p></details>
  </>}
  {compact&&<small className="marks-foot">払戻をそろえる配分を仮定した理論値</small>}
 </div>;
}
