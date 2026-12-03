'use client';
import type {Race} from '@/lib/bank';
import {aggregateDayBalance,type DayBalanceRow} from '@/lib/venue-day-balance';
const yen=(n:number)=>`${n.toLocaleString('ja-JP')}円`;
export default function VenueDayBalance({races,rows,start,onRefresh,unit='100',basisLabel='従来型・限定なし・4項目'}:{unit?:string;basisLabel?:string;races:Race[];rows:Record<string,DayBalanceRow>;start:string;onRefresh:()=>void}){
 if(!races.length)return null;
 const {date,track}=races[0],s=aggregateDayBalance(races,rows,date,track),ready=s.settled>0||s.complete;
 return <section className="venue-day-balance" aria-label="選択日の競輪場別収支">
  <div className="day-balance-heading"><h3>この日・この場の収支</h3><button type="button" className="outline-button" onClick={onRefresh}>再集計</button></div>
  <p><strong>{date} ／ {track}</strong></p>
  <p className="day-balance-basis">{basisLabel}の中心案・1点{unit}円の試算。実績の集計開始：{start}</p>
  <div className="day-balance-cards" aria-live="polite">
   <div className="day-balance-roi"><small>{s.complete?'回収率':'確定分の回収率'}</small><strong>{s.roi===null?'—':`${s.roi.toLocaleString('ja-JP',{minimumFractionDigits:2,maximumFractionDigits:2})}％`}</strong></div>
   <div><small>確定分の購入額</small><strong>{ready?yen(s.stake):'—'}</strong></div>
   <div><small>払戻・返還合計</small><strong>{ready?yen(s.returned):'—'}</strong></div>
   <div className={`day-balance-net ${s.net>0?'positive':s.net<0?'negative':''}`}><small>{s.complete?'差引収支':'確定分の収支'}</small><strong>{ready?`${s.net>0?'+':''}${yen(s.net)}`:'—'}</strong></div>
   <div><small>的中レース</small><strong>{s.hits} R</strong></div>
  </div>
  <p>{s.complete?'全レースの集計完了':`確認済み ${s.settled+s.skipped}/${s.total} R`} ／ 確定{s.played} R{s.cancelled?`・中止${s.cancelled} R`:''}{s.skipped?`・買い目なし${s.skipped} R`:''}</p>
  {s.pending>0&&<p>未確定・確認中 {s.pending} R{s.pendingStake?`（買い目額 ${yen(s.pendingStake)}）`:''}。この分は確定収支に含めていません。</p>}
  <p className="day-balance-note">回収率＝払戻・返還合計÷確定分の購入額×100。未確定分は含みません。</p>
  {s.refund>0&&<p>返還額 {yen(s.refund)}を含みます。</p>}
  <details><summary>レース別の内訳を見る</summary><div className="table-wrap"><table><thead><tr><th>R</th><th>点数</th><th>購入額</th><th>払戻・返還</th><th>収支</th><th>状態</th></tr></thead><tbody>{s.rows.map(row=>{const race=races.find(r=>r.id===row.raceId)!;return <tr key={row.raceId}><td>{race.no}R</td><td>{row.points??'—'}</td><td>{row.stake===null?'—':yen(row.stake)}</td><td>{row.net===null?'—':yen((row.payout??0)+(row.refund??0))}</td><td>{row.net===null?'—':`${row.net>0?'+':''}${yen(row.net)}`}</td><td>{row.message}</td></tr>;})}</tbody></table></div></details>
  <p className="day-balance-note">選択中の表示・1点あたり金額を全レース共通で使用します。④全ては重複除外後の買い目で計算し、構成別の収支額を足し合わせません。表示・日付・競輪場を切り替えると再集計します。実際の購入記録ではありません。</p>
 </section>;
}
