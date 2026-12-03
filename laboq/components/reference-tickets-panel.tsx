'use client';
import {useMemo,useState} from 'react';
import CombinedOddsPanel from '@/components/combined-odds-panel';
import {combinedOdds} from '@/lib/combined-odds';
import {mergeReference,type ReferencePattern} from '@/lib/reference-tickets';
import {compositeReference,AXIS_PRIORITY,type EvidenceAxis} from '@/lib/independent-reference';
import type {Entry} from '@/lib/bank';
import {matchingResultTickets,type RaceResult} from '@/lib/race-result';
import {classScopeLabel} from '@/lib/result-filters';
import {sameOddsRoster,type RaceOdds} from '@/lib/race-odds';
import ReferenceEvidenceStatus from '@/components/reference-evidence-status';

export default function ReferenceTicketsPanel({axes,entries,lines,lineLoading,raceId,start,grade,raceGrade,sameClass,raceResult,market=null}:{axes:EvidenceAxis[];entries:Entry[];lines:number[][]|null;lineLoading:boolean;raceId:string;start:string;grade:boolean;raceGrade:string;sameClass:boolean;raceResult:RaceResult|null;market?:RaceOdds|null}){
 const result=useMemo(()=>compositeReference(axes,entries,lines),[axes,entries,lines]);
 const prices=sameOddsRoster(market,raceId,entries)?market:null;
 const gradeBasis=grade?(raceGrade?`${raceGrade}限定`:'開催グレード不明：保留'):'全グレード';
 const classBasis=sameClass?`${classScopeLabel(entries)}限定`:'全級区分';
 const [selected,setSelected]=useState<string[]>([]);
 const [unit,setUnit]=useState('100');
 const picked=result.patterns.filter(p=>selected.includes(p.id));
 const combined=mergeReference(picked),raw=picked.reduce((n,p)=>n+p.points,0);
 const aggregate=combinedOdds(combined,prices?.odds??{},Number(unit));
 function download(){
  const rows=[['レースID','ロジック','使用項目','集計開始','同グレード限定','買い目の集計グレード','対象レースのグレード','同級区分限定','買い目の集計級区分','判断','頭候補','券種','1着','2着','3着','該当パターン','根拠','自信度の評価状況','自信度の扱い','3連単オッズ（倍）','オッズ公開元更新時刻','オッズ取得時刻','確定オッズ','集合の合成オッズ（理論値）','1点あたり試算金額（円）','集合の総投資（円）','1組的中時の最小払戻（円）','1組的中時の最大払戻（円）'],...combined.map(t=>{
   const sources=picked.filter(p=>p.tickets.some(x=>x.join('-')===t.join('-')));
   return [raceId,result.version,axes.filter(a=>result.usable.includes(a.id)).map(a=>a.name).join(' / '),start,grade?'あり':'なし',gradeBasis,raceGrade||'未入力',sameClass?'あり':'なし',classBasis,result.mode,result.heads.join('・'),'3連単',...t,sources.map(p=>p.title).join(' / '),sources.map(p=>p.reason).join(' / '),'未評価','根拠未検証の数値採点を廃止',prices?.odds[t.join('-')]??'',prices?.observedAt??'',prices?.fetchedAt??'',prices?prices.confirmed?'はい':'未確認':'未取得',aggregate.synthetic??'',aggregate.unitValid?Number(unit):'',aggregate.total??'',aggregate.equal?.minPayout??'',aggregate.equal?.maxPayout??''];
  })];
  const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(c=>'"'+String(c).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`haruq_${raceId}_composite_reference.csv`;a.click();URL.revokeObjectURL(url);
 }
 const hits=(p:Pick<ReferencePattern,'tickets'>)=>matchingResultTickets(raceResult,raceId,p.tickets);
 const field=(p:ReferencePattern,index:number)=>p.fields[index].join('・');
 return <section className="reference-panel" aria-label="総合参考買い目">
  <div className="reference-heading"><div><span className="new-tag">COMPOSITE REFERENCE</span><h3>{result.singleAxisName?`${result.singleAxisName}の印とラインから組む参考買い目`:'複数の印とラインから組む参考買い目'}</h3></div><span className="pill">3連単 · {gradeBasis} · {classBasis}</span></div>
  <p className="reference-status" role="status"><strong>買い目の集計条件：{gradeBasis} ／ {classBasis}</strong> ／ {start}から対象レースの前日まで。{grade?'表示項目すべてを同じ開催グレードの実績に絞り、印・候補・買い目を再計算しています。資料不足は他グレードで補いません。':'開催グレードを限定せず、表示項目の印から買い目を組みます。'}{sameClass?'各選手の現在の級区分と同じ級で走った実績だけを使用します。':''}</p>

  {result.singleAxisName&&<p className="reference-status">今回は「{result.singleAxisName}」の印を使用しています。使える項目が1つでも、その印とラインから参考買い目を出します。</p>}
  {raceResult?.raceId===raceId&&raceResult.status==='confirmed'&&<p className="marks-foot">確定結果を含む案を緑色で表示します。現在の条件で再計算した参考案との照合です。</p>}

  <p className="marks-foot">表示項目を同格に扱い、従来の印の質から組み立てます。項目名による固定の優先順位は設けず、◎の個数だけで順位・頭固定を決めません。</p>
  <div className="reference-decision"><strong>{result.mode}</strong><p>{result.decision}</p><span>頭候補：{result.heads.length?result.heads.map(c=>`${c}番`).join('・'):'保留'} ／ 比較に使用：{result.usable.length}項目</span>{result.heads.length>0&&<p>{result.placeDecision}</p>}</div>

  <div className="priority-summary" aria-label="印の優先度"><strong>総合判断での印の優先度</strong><div>{[...result.summaries].sort((a,b)=>a.priority.tier-b.priority.tier).map(s=><span key={s.entry.car}><b className={'car mini car-'+s.entry.car}>{s.entry.car}</b><span>{s.entry.name}<small>{s.priority.label}</small></span></span>)}</div></div>
  {lineLoading&&<p className="reference-status">ライン取得中です。取得後に役割別の印と買い目を更新します。</p>}
  {result.notices.map(n=><p className="reference-status" key={n}>{n}</p>)}
  {['中心案','3着の補完','別展開の補完','ライン連動','逆転の補完'].map(category=>{
   const patterns=result.patterns.filter(p=>p.category===category);
   return patterns.length?<div className="reference-category" key={category}><h4>{category}<span>{patterns.length}案</span></h4><div className="reference-cards">{patterns.map(p=><article className={'reference-card '+(selected.includes(p.id)?'chosen':'')+(hits(p).length?' hit-reference':'')} key={p.id}>
    <label className="reference-choice"><input type="checkbox" checked={selected.includes(p.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/><strong>{p.title}</strong><span>{p.points}点</span>{hits(p).length>0&&<span className="reference-hit-badge">的中</span>}</label>
    <div className="formation-fields" aria-label={`1着 ${field(p,0)}、2着 ${field(p,1)}、3着 ${field(p,2)}`}>{[0,1,2].map(i=><div key={i}><small>{i+1}着</small><b>{field(p,i)}</b></div>)}</div><p>{p.reason}</p><CombinedOddsPanel tickets={p.tickets} odds={prices?.odds??{}} compact/><details className="reference-odds"><summary>組番ごとの3連単オッズ</summary><p className="marks-foot">{prices?`${new Date(prices.fetchedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})}取得（日本時間）・${prices.confirmed?'確定オッズ':'取得時点'}`:'オッズ取得待ち。未取得は「—」表示です。'}</p><div className="table-wrap"><table><thead><tr><th>組番</th><th>オッズ（倍）</th></tr></thead><tbody>{p.tickets.map(t=><tr key={t.join('-')}><td>{t.join('-')}</td><td>{prices?.odds[t.join('-')]?.toLocaleString('ja-JP',{minimumFractionDigits:1,maximumFractionDigits:1})??'—'}</td></tr>)}</tbody></table></div></details>{hits(p).length>0&&<p className="reference-hit-combinations">的中組番：<strong>{hits(p).join(" ／ ")}</strong></p>}
   </article>)}</div></div>:null;
  })}
  {!result.patterns.length&&<p className="reference-status">現状の資料から組める総合参考買い目はありません。</p>}
  <CombinedOddsPanel tickets={combined} odds={prices?.odds??{}} unit={unit} onUnitChange={setUnit} entries={entries} recommendationPending={lineLoading}/>
  <div className={"reference-total"+(hits({tickets:combined}).length?" hit-reference":"")}><div><strong>選択 {picked.length}案 · 重複除外 {combined.length}点</strong>{hits({tickets:combined}).length>0&&<span className="reference-hit-badge">選択した案に的中あり：{hits({tickets:combined}).join(" ／ ")}</span>}<small>延べ{raw}点 / 重複{raw-combined.length}点を除外</small></div><button className="outline-button" disabled={!combined.length} onClick={download}>参考買い目CSV</button></div>
  <details className="reference-evidence-details"><summary>各項目の印・実出走数・候補の根拠を見る</summary>
  <p className="reference-description">表示項目を同格に扱い、従来の印の質から候補と組を選びます。同バンク・同周長だけの評価を項目名で格下げしません。集計は指定条件だけを使い、他の級区分・グレードへ自動で切り替えません。</p>
  <div className="table-wrap reference-evidence"><table><caption>各項目の印と実出走数</caption><thead><tr><th className="sticky-col">選手</th>{axes.map(a=><th key={a.id}>{a.name}<small>{`${AXIS_PRIORITY[a.id]??'補助'} / ${result.usable.includes(a.id)?'買い目に使用':'表示・照合用'}`}</small><small>{result.coverage.find(c=>c.id===a.id)?.known??0}/{result.coverage.find(c=>c.id===a.id)?.total??entries.filter(e=>!e.absent).length}選手の実績</small></th>)}<th>上位評価の傾向</th><th>相手評価の傾向</th><th>今回の扱い</th></tr></thead><tbody>{result.summaries.map(s=><tr key={s.entry.car}><td className="sticky-col"><div className="rider-cell"><span className={'car car-'+s.entry.car}>{s.entry.car}</span><strong>{s.entry.name}</strong></div></td>{s.marks.map(a=><td key={a.id} className={a.used?'':'muted'}><b>{a.mark??'—'}</b><small className="evidence-count">{a.starts??0}走 ／ 勝率{a.available&&a.starts?`${(100*(a.first??0)/a.starts).toFixed(1)}%`:'—'}</small></td>)}<td><strong>{s.upperProfile}</strong></td><td>{s.placeProfile}</td><td>{s.selection}</td></tr>)}</tbody></table></div>
  </details>
  <ReferenceEvidenceStatus status={result.evidenceStatus}/>
  <p className="reference-foot">実績と並び予想に基づく参考形です。形の選択規則は未検証で、最適性・的中率・収益性は確認していません。オッズ・購入判定・資金配分は含みません。すべての案を買う意味ではありません。</p>
 </section>;
}
