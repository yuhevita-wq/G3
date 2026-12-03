import {AXIS_CATALOG} from '@/lib/axis-catalog';
import type {Entry} from '@/lib/bank';
import type {EvidenceAxis} from '@/lib/composite-reference';

export default function RaceMarksOverview({entries,axes,basisLabel,axisSources}:{entries:Entry[];axes:EvidenceAxis[];basisLabel:string;axisSources?:Record<string,string[]>}){
 const rows=[...entries].sort((a,b)=>a.car-b.car);
 return <section className="race-marks-overview" aria-labelledby="race-marks-overview-title">
  <div className="line-heading"><h3 id="race-marks-overview-title">車番順の印一覧</h3><span className="pill">発走前から確認</span></div>
  <p className="marks-foot">{basisLabel} ／ ◎ ○ ▲ △</p>
  <div className="table-wrap"><table><caption className="sr-only">出走選手を車番順に並べた各項目の印。結果の公開状況に関係なく表示します。</caption><thead><tr><th scope="col" className="sticky-col">車番・選手</th>{axes.map(axis=><th scope="col" key={axis.id}>{axis.name}{axisSources?.[axis.id]&&<small className="evidence-count">採用：{axisSources[axis.id].join('・')}</small>}</th>)}</tr></thead>
   <tbody>{rows.map(entry=><tr key={entry.car}><th scope="row" className="sticky-col"><div className="rider-cell"><span className={`car car-${entry.car}`}>{entry.car}</span><span>{entry.name}{entry.absent&&<small className="no-match">欠場</small>}</span></div></th>{axes.map(axis=>{const row=axis.rows.find(r=>r.entry.car===entry.car),mark=entry.absent?'—':row?.mark||'—';return <td key={axis.id}><span className="rider-mark" aria-label={`${entry.name} ${axis.name} ${mark==='—'?'印なし・資料未確認':mark}`}>{mark}</span><small className="evidence-count">{row?.starts??0}走</small></td>;})}</tr>)}</tbody>
  </table></div>
  <details className="unified-details"><summary>{axes.length}項目の集計条件・資料不足の扱い</summary>{AXIS_CATALOG.filter(a=>axes.some(axis=>axis.id===a.id)).map(a=><p key={a.id} className="marks-foot"><strong>{a.name}：</strong>{a.description}</p>)}<p className="marks-foot">対象日当日と未来の結果は集計に使いません。構成を切り替えると、その構成で採用する項目の印だけを表示します。資料不足・同評価で保留された印を補完しません。</p></details>
  <p className="marks-foot">「—」は印なし・資料不足。集計条件や並びの更新に連動します。</p>
 </section>;
}
