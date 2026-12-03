import {judgePurchase,PURCHASE_JUDGMENT_DATA,type JudgmentEvidence,type JudgmentStats} from '@/lib/purchase-judgment';
import type {UnifiedReference} from '@/lib/independent-reference';
import type {Race,Entry} from '@/lib/bank';
const labels:Record<string,string>={good:'前半2期間で黒字',bad:'前半2期間で赤字',mixed:'成績が不安定',insufficient:'標本不足'};
const roi=(v:JudgmentStats|undefined)=>v?.roi===null||v?.roi===undefined?'—':`${v.roi.toFixed(1)}％`;
const yen=(v:number)=>`${v.toLocaleString('ja-JP')}円`;
function EvidenceRow({name,value,assessment}:{name:string;value:JudgmentEvidence|null;assessment?:JudgmentStats}){return <tr><th>{name}<small>{labels[value?.status??'insufficient']}</small></th>{[...(value?.periods??[undefined,undefined]),assessment].map((s,i)=><td key={i}><strong>{roi(s)}</strong><small>{s?.races??0}レース</small>{s&&<small>購入{yen(s.cost)}／払戻{yen(s.returned)}</small>}</td>)}</tr>;}
export default function PurchaseJudgmentPanel({result,race,entries,start,standard,pending}:{result:UnifiedReference;race:Race;entries:Entry[];start:string;standard:boolean;pending:boolean}){
 const j=judgePurchase({race,entries,start,standard,pending,model:result.version,axes:result.axes,heads:result.reference.heads,points:result.tickets.length});
 const data=PURCHASE_JUDGMENT_DATA,profileTest=(data.profileAssessment as Record<string,JudgmentStats>)[j.profile.key];

 const featureLabels={agreement:'① ◎の一致・分散',connection:'② ◎○とライン',breadth:'③ 項目の支持',sample:'④ 実績の厚み'} as const;
 return <article className="unified-output" aria-label="出力状態の観測">
  <div className="unified-output-heading"><strong>出力状態の観測〈購入判定には未採用〉</strong></div>
  <p>{j.reason}</p>
  <p className="marks-foot">観測対象は限定なし・4項目統合・2025年1月から集計した標準中心案。表示する予想や買い目は削除しません。追加展開を選択した集合は別の観測が必要です。</p>
  <div className="unified-basis">{Object.entries(featureLabels).map(([key,label])=><span key={key}>{label}<strong>{j.profile[key as keyof typeof featureLabels]}</strong></span>)}</div>
  <p className="marks-foot">◎○の根拠実績は最少{j.profile.minimumStarts??'—'}走。4つの出力状態の組み合わせで確認します。</p>
  <div className="table-wrap"><table><thead><tr><th>判定材料</th><th>1〜3月</th><th>4〜6月</th><th>7〜9月〈確認〉</th></tr></thead><tbody>
   <EvidenceRow name="4状態の組み合わせ" value={j.state} assessment={profileTest}/>
  </tbody></table></div>
  <p className="marks-foot">1〜6月で基準を固定。各期間30レース以上を必要とし、両期間黒字・各3的中以上を「良好」とします。これは過去会計の区分であり、購入・見送りの指示には使いません。</p>
  <p className="marks-foot">前半2期間が黒字だった状態は、7〜9月に{data.assessment.candidate.races}件、回収率{roi(data.assessment.candidate)}でした。前半赤字群は{roi(data.assessment.skip)}、その他は{roi(data.assessment.hold)}、全体は{roi(data.assessmentBaseline)}です。<strong>市場価格との比較がないため、この4状態だけで買う判定は出しません。</strong></p>

 </article>;
}
