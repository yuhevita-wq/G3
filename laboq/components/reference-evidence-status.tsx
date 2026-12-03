import type {referenceEvidenceStatus} from '@/lib/reference-evidence-status';

export default function ReferenceEvidenceStatus({status}:{status:ReturnType<typeof referenceEvidenceStatus>}){
 return <details className="reference-combined"><summary>自信度・資料状況</summary>
  <p><strong>自信度：数値未評価</strong>。100点採点は廃止しました。各項目の実出走数と資料不足を分けて表示します。</p>
  <p className="marks-foot">並び：{status.lineReady?'確認済み':'未確認'} ／ 対象：{status.field}車。以下の出走数は印を付けた選手の過去実績です。同じレースを含む項目があるため、項目間で合算しません。</p>
  <div className="table-wrap"><table><thead><tr><th>評価項目</th><th>実績あり</th><th>印付き候補</th><th>候補の実出走数</th><th>未評価の車番</th></tr></thead><tbody>{status.axes.map(a=><tr key={a.id}><td>{a.name}</td><td>{a.known}/{status.field}人</td><td>{a.marked}人</td><td>{a.minimumStarts===null?'—':a.minimumStarts===a.maximumStarts?`${a.minimumStarts}走`:`${a.minimumStarts}〜${a.maximumStarts}走`}</td><td>{a.missing.length?a.missing.join('・'):'なし'}</td></tr>)}</tbody></table></div>
  <p className="marks-foot">各選手の印と実出走数は下の詳細で確認できます。資料がないことと、評価が低いことを区別します。</p>
 </details>;
}
