'use client';
import {useMemo} from 'react';
import {compareResultFilters} from '@/lib/filter-comparison';
import type {MarkInput} from '@/lib/marks';
import type {Race,Scope} from '@/lib/bank';
import type {ResultFilters} from '@/lib/result-filters';
export default function FilterComparisonPanel({inputs,race,tracks,types,start,scope,before,after,scopeName}:{inputs:MarkInput[];race:Race;tracks:string[];types:string[];start:string;scope:Scope;before:ResultFilters;after:ResultFilters;scopeName:string}){
 const comparison=useMemo(()=>compareResultFilters(inputs,race,tracks,types,start,scope,before,after),[inputs,race,tracks,types,start,scope,before,after]);
 const total=(key:'beforeStarts'|'afterStarts')=>comparison.rows.reduce((n,r)=>n+r[key],0);
 return <section className="filter-comparison" aria-label="絞り込み条件の切り替え前後の比較">
  <h3>絞り込み条件を変えるとどう変わったか</h3>
  <p><strong>{comparison.beforeLabel}</strong> → <strong>{comparison.afterLabel}</strong></p>
  <p className="context-description">同じ期間・並びで、直前の絞り込み条件と比較します。下表の出走数と印は「{scopeName}」、中心候補と参考買い目は4項目を複合した結果です。</p>
  <div className="filter-change-summary"><span>対象選手の実出走合計 <b>{total('beforeStarts')} → {total('afterStarts')}走</b></span><span>中心候補 <b>{comparison.beforeHeads.join('・')||'なし'} → {comparison.afterHeads.join('・')||'なし'}</b></span><span>全参考案の重複除外点数 <b>{comparison.beforePoints} → {comparison.afterPoints}点</b></span></div>
  <div className="table-wrap"><table><thead><tr><th>選手</th><th>出走数 前 → 後</th><th>印 前 → 後</th><th>総合での扱い 前 → 後</th></tr></thead><tbody>{comparison.rows.map(r=><tr key={r.entry.car}><td>{r.entry.car} {r.entry.name}</td><td>{r.beforeStarts} → {r.afterStarts}走</td><td><strong>{r.beforeMark} → {r.afterMark}</strong></td><td>{r.beforeRole} → {r.afterRole}</td></tr>)}</tbody></table></div>
  {comparison.changedCenters.length?<div className="filter-change-reasons"><h4>中心候補が変わった根拠</h4>{comparison.changedCenters.map(change=><p key={change.car}><strong>{change.car} {change.name}：{change.entered?'中心候補に追加':'中心候補から外れた'}</strong><br/>{change.reason}</p>)}</div>:<p className="context-description">中心候補は変わりません。出走数や相手候補の変化は表と参考買い目で確認できます。</p>}
  {comparison.beforeCanCompose!==comparison.afterCanCompose&&<p className="reference-status">買い目の作成：{comparison.beforeCanCompose?'作成可':'組み立て不可'} → {comparison.afterCanCompose?'作成可':'組み立て不可'}。資料が少なくても、条件内の印を複合して組める場合は出力します。</p>}
 </section>;
}
