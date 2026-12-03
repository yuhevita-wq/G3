'use client';
import {pricePurchaseDecision,PRICE_PURCHASE_EVIDENCE as evidence} from '@/lib/price-purchase-decision';
import {ticketForms} from '@/lib/placement-calibration';
import type {UnifiedReference} from '@/lib/independent-reference';
import type {Race,Entry} from '@/lib/bank';
import type {RaceOdds} from '@/lib/race-odds';
import type {RaceResult} from '@/lib/race-result';
import {settleDayBalance} from '@/lib/venue-day-balance';
const yen=(n:number)=>`${n.toLocaleString('ja-JP')}円`;
export default function PricePurchasePanel({result,race,entries,start,standard,pending,market,unit,raceResult}:{result:UnifiedReference;race:Race;entries:Entry[];start:string;standard:boolean;pending:boolean;market:RaceOdds|null;unit:number;raceResult:RaceResult|null}){
 const d=pricePurchaseDecision({race,entries,start,standard,pending,market,unit,tickets:result.tickets,model:result.version});
 const title=d.status==='ready'?(d.confirmed?'低配当整理後の参考候補〈確定価格〉':'低配当整理後の購入候補〈利益未実証〉'):d.status==='empty'?'整理後の候補なし':d.status==='waiting'?'価格待ち':'未判定';
 const settlement=d.status==='ready'?settleDayBalance(race,entries,d.selectedTickets,raceResult):null;
 const forms=ticketForms(d.selectedTickets,'price-trim','価格整理後の候補','元の予想のうち、低配当整理で残した組番。');
 function download(){
  const rows=[['レースID','券種','1着','2着','3着','表示オッズ','1点試算額','判定','価格取得時刻'],...d.selectedTickets.map(t=>[race.id,'3連単',...t,market?.odds[t.join('-')]??'',unit,'低配当整理後・利益未実証',market?.fetchedAt??''])];
  const csv='\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`haruq-price-candidates-${race.id}.csv`;a.click();URL.revokeObjectURL(url);
 }
 return <article className="unified-output" aria-label="低配当整理後の購入候補">
  <div className="unified-output-heading"><strong>{title}</strong>{d.status==='ready'&&<button className="outline-button" onClick={download}>整理後の候補CSV</button>}</div>
  <p>{d.reason}</p>
  <p>レース全体の合成オッズで見送りません。上限も設けません。元の点数以上の表示オッズを持つ組番は、この整理では維持します。</p>
  {d.status==='ready'&&d.aggregate.equal&&<>
   <div className="combined-equal"><span>元の予想<strong>{d.originalAggregate.count}点</strong></span><span>整理後の候補<strong>{d.aggregate.count}点</strong></span><span>総購入額<strong>{yen(d.aggregate.equal.total)}</strong></span><span>1組的中時の最小払戻<strong>{yen(d.aggregate.equal.minPayout)}</strong></span></div>
   <div className="unified-formations">{forms.map(p=><div className="unified-formation" key={p.id}><div><strong>{p.fields.map(f=>f.join('・')).join(' − ')}</strong><span>{p.points}点</span></div></div>)}</div>
  </>}
  {settlement?.status==='settled'&&<p><strong>整理後の候補：{settlement.hit?'的中':'不的中'}</strong> ／ 各組{yen(unit)}で購入{yen(settlement.stake!*unit/100)}、払戻{yen(settlement.payout!*unit/100)}、収支{yen(settlement.net!*unit/100)}</p>}
  <p className="marks-foot">元の予想・中心案・的中表示は下にそのまま残します。この候補と元の買い目を区別してください。追加展開を合算した集合は整理対象外です。確定価格は事後の参考照合であり、購入前に買えたとは扱いません。</p>
  <details><summary>外した低配当の組番を見る（{d.removedTickets.length}点）</summary><p>{d.removedTickets.map(t=>t.join('−')).join(' ／ ')||'なし／価格確認待ち'}</p></details>
  <p><strong>照合対象{evidence.coverage.toLocaleString()}レースの万車券的中{evidence.baseline.highHits}件は、整理後も{evidence.selected.highHits}件すべて残りました。</strong>将来の高配当を一件も外さない保証ではありません。</p>
  <p>整理後の過去回収率は{evidence.selected.roi.toFixed(2)}％、収支は−{yen(-evidence.selected.net)}でした。高配当を残す修正であり、利益を出す購入判断や回収率200％を実証したものではありません。表示価格は変動します。</p>
  <details><summary>価格整理の方法</summary><p>全点同額で買う前提で、最安組番のオッズが現在の点数を下回る場合、その最安同価格群だけを外して点数と費用を再計算します。これを表示価格で1組的中時に購入総額を下回る組番がなくなるまで繰り返します。同価格を車番の都合で分けません。確率や結果、バンク相性、印の一致で採否を決めません。</p></details>
 </article>;
}
