'use client';
import type {Race} from '@/lib/bank';
import {MEETING_PERFORMANCE,meetingPerformance} from '@/lib/meeting-performance';
const yen=(n:number|null)=>n===null?'—':`${n>0?'+':''}${n.toLocaleString('ja-JP')}円`;
type Stats={meetings:number;profitable:number;blackRate:number;medianNet:number|null;meanNet:number|null;roi:number|null;worst:number|null};
function Summary({s}:{s:Stats}){
 return s.meetings?<><strong>黒字 {s.profitable}/{s.meetings}開催（{s.blackRate.toFixed(1)}%）</strong><small>開催損益の中央値 {yen(s.medianNet)}</small><small>1開催平均 {yen(s.meanNet===null?null:Math.round(s.meanNet))} ／ 回収率{s.roi?.toFixed(1)}%</small><small>最悪開催 {yen(s.worst)}</small></>:<>照合済みの開催なし</>;
}
export default function MeetingPerformancePanel({race,enabled}:{race:Race;enabled:boolean}){
 if(!enabled)return <p className="marks-foot">開催別収支の比較は、2025年1月1日からの実績を使う「限定なし・4項目・中心案」に対応しています。</p>;
 const view=meetingPerformance(race.track),venues=MEETING_PERFORMANCE.conditions.filter(row=>row.track&&row.day===null);
 return <aside className="meeting-performance" aria-label="競輪場・開催日目別の開催収支">
  <h4>競輪場・開催日目別の開催収支</h4>
  <p>1場所＝同じ競輪場の初日から最終日までの1開催。各組100円で中心案を買った試算です。日目別は、その日目だけを購入した場合の1開催あたりの収支です。</p>
  <p><strong>多くの開催で黒字が再現した条件は未確認</strong>。総収支が両期間プラスの候補は4条件ありますが、確認期間が3〜4開催と少なく、検証済みの得意条件とはしていません。</p>
  <details><summary>総収支がプラスだった場所・日目の候補を見る（探索）</summary><div className="table-wrap"><table><thead><tr><th>候補</th><th>1〜6月</th><th>7〜9月</th></tr></thead><tbody>{MEETING_PERFORMANCE.roiCandidates.map(row=><tr key={`${row.track}-${row.day}`}><td>{row.track}・{row.day===null?'開催全体':`${row.day}日目`}</td><td><Summary s={row.discovery}/></td><td><Summary s={row.confirmation}/></td></tr>)}</tbody></table></div><p>確認期間の結果も見て選んだ探索候補です。少数開催や高配当への依存があり、独立検証済みの購入推奨ではありません。</p></details>
  {race.date<=MEETING_PERFORMANCE.periodEnd&&<p>以下は対象レースより後の結果も含む過去集計です。当時の購入判定ではありません。</p>}
  <div className="table-wrap"><table><caption>{race.track}の収支</caption><thead><tr><th>購入対象</th><th>1〜6月：観測</th><th>7〜9月：確認</th></tr></thead><tbody>{view.conditions.map(row=><tr key={row.day??'all'} className={row.day===race.day?'current-role':''}><td>{row.day===null?'開催全体':`${row.day}日目`}{row.day===race.day?'（選択中）':''}</td><td><Summary s={row.discovery}/></td><td><Summary s={row.confirmation}/></td></tr>)}</tbody></table></div>
  {!view.conditions.length&&<p>この競輪場の、開催全体を照合できた資料はありません。</p>}
  <details><summary>この競輪場の1開催ごとの収支を見る</summary><div className="table-wrap"><table><thead><tr><th>開催期間</th><th>購入額</th><th>払戻額</th><th>開催収支</th></tr></thead><tbody>{view.ledger.map(m=><tr key={m.meetingId}><td>{m.start}〜{m.end}</td><td>{m.cost.toLocaleString()}円</td><td>{m.returned.toLocaleString()}円</td><td>{yen(m.net)}</td></tr>)}</tbody></table></div></details>
  <details><summary>全競輪場の開催収支を比較する</summary><div className="table-wrap"><table><thead><tr><th>競輪場</th><th>1〜6月</th><th>7〜9月</th></tr></thead><tbody>{venues.map(row=><tr key={row.track}><td>{row.track}</td><td><Summary s={row.discovery}/></td><td><Summary s={row.confirmation}/></td></tr>)}</tbody></table></div></details>
  <p>保存日程と全レースの決着・払戻を照合できた602開催を使用。未照合や期間境界を含む76開催は除外しています。欠損を払戻0円とはしていません。両期間は従来研究で観測済みで、完全な未知期間の検証ではありません。</p>
 </aside>;
}
