'use client';
import {useEffect,useRef,useState} from 'react';
import type {Entry,Race} from '@/lib/bank';
import type {UnifiedReference} from '@/lib/independent-reference';
import manifest from '@/public/data/bank-watch/index.json';
import {WATCH_AXES,WATCH_AXIS_NAMES,comparisonLabel,currentBankWatch,priorWatchEvents,validWatchShard,watchFinish,watchOutcomeCounts,type BankWatchIndex,type BankWatchShard} from '@/lib/bank-watch';

const index:BankWatchIndex=manifest;
type Load={track:string;status:'loading'|'ready'|'error';data:BankWatchShard|null;error?:string};

export default function BankWatchPanel({race,entries,result,start,lineLoading}:{race:Race;entries:Entry[];result:UnifiedReference;start:string;lineLoading:boolean}){
 const [load,setLoad]=useState<Load|null>(null),[retry,setRetry]=useState(0);
 const cache=useRef(new Map<string,BankWatchShard>());
 useEffect(()=>{
  const track=race.track,asset=index.tracks[track],controller=new AbortController();
  if(!asset){setLoad({track,status:'ready',data:null});return;}
  const cached=cache.current.get(track);if(cached){setLoad({track,status:'ready',data:cached});return;}
  setLoad({track,status:'loading',data:null});
  (async()=>{
   const response=await fetch(`/data/bank-watch/${asset.file}?v=${asset.sha256}`,{signal:controller.signal});
   if(!response.ok)throw Error('台帳を読み込めませんでした。');
   const data:unknown=await response.json();if(!validWatchShard(data,track))throw Error('台帳の競輪場を確認できませんでした。');
   if(!controller.signal.aborted){cache.current.set(track,data);setLoad({track,status:'ready',data});}
  })().catch(e=>{if(!controller.signal.aborted)setLoad({track,status:'error',data:null,error:e instanceof Error?e.message:'台帳の取得に失敗しました。'});});
  return()=>controller.abort();
 },[race.track,retry]);
 const currentLoad=load?.track===race.track?load:null;
 // conditions.axes retains all four axes even when ticket generation is single-source.
 const selected=result.conditions.find(c=>c.id===result.conditionId);
 const cards=entries.filter(e=>!e.absent).map(entry=>{
  const current=currentBankWatch(selected?.axes??[],entry);
  const events=priorWatchEvents(currentLoad?.data?.profiles[entry.key],entry,race);
  return {entry,current,events,counts:watchOutcomeCounts(events)};
 }).filter(c=>c.current.qualifies||c.events.length>0);
 const currentCount=cards.filter(c=>c.current.qualifies).length;
 return <section className="bank-watch-panel" aria-label="同バンク独自評価の観測台帳">
  <div className="bank-watch-heading"><div><span className="label-mini">重点観測</span><h3>同バンク独自評価の観測台帳</h3></div><span className="pill">今回該当 {currentCount}人</span></div>
  <p className="bank-watch-description">同バンクに◎○が付き、他の3項目には◎○が付かない選手を確認します。今回は「{selected?.label??'指定条件'}」・{start}から前日までの4項目の印で照合しています。</p>
  <p className="marks-foot">保存台帳の抽出基準：{index.historyStart}開始・限定なし。履歴は対象レースの前日までに絞って表示します。</p>
  {lineLoading&&<p className="marks-foot" role="status">並びの取得後に、同役割の印と今回の該当状況を更新します。</p>}
  {(!currentLoad||currentLoad.status==='loading')&&<p role="status" className="marks-foot">{race.track}の過去の観測記録を読み込んでいます。</p>}
  {currentLoad?.status==='error'&&<div className="bank-watch-error" role="alert">{currentLoad.error} 過去の記録の有無は未確認です。<button className="outline-button" onClick={()=>setRetry(n=>n+1)}>台帳を再取得</button></div>}
  <div className="bank-watch-cards">{cards.map(({entry,current,events,counts})=><article className={'bank-watch-card'+(current.qualifies?' bank-watch-current':'')} key={entry.key}>
   <div className="bank-watch-rider"><span className={`car car-${entry.car}`}>{entry.car}</span><div><strong>{entry.name}</strong><small>{entry.pref}・{entry.term}期 ／ {race.track}</small></div><span className="bank-watch-badge">{current.qualifies?current.comparison==='complete'?'今回：同バンクだけ上位':'今回：同バンク上位・比較に未評価あり':'過去に該当記録あり'}</span></div>
   <p className="bank-watch-comparison">{current.qualifies?comparisonLabel(current.comparison):'今回は観測条件に該当しません。'}{current.qualifies&&current.comparison!=='complete'?' 未評価は低評価や不一致と区別します。':''}</p>
   <div className="bank-watch-marks">{(['track',...WATCH_AXES] as const).map(axis=>{const m=axis==='track'?current.bank:current.others[axis];return <span key={axis}>{WATCH_AXIS_NAMES[axis]}<b>{m.n?m.mark:'未評価'}</b><small>{m.n}走</small></span>;})}</div>
   {currentLoad?.status==='ready'&&(events.length>0?<>
    <p className="bank-watch-summary">前日までの該当 {counts.total}回：1着 {counts.first}回・2着 {counts.second}回・3着 {counts.third}回・その他 {counts.other}回{counts.notStarted?`・未出走 ${counts.notStarted}回`:''}</p>
    <details className="bank-watch-history"><summary>印・条件・実着順の履歴 {events.length}件を開く</summary>
     <div className="table-wrap"><table><thead><tr><th>日付・レース</th><th>レース条件</th><th>同バンクの印と根拠</th><th>他3項目の印・出走数</th><th>比較状況</th><th>並び</th><th>実着順</th></tr></thead><tbody>{events.map(e=><tr key={`${e.raceId}-${e.car}`}>
      <td>{e.date}<small>{e.no}R・{e.car}番</small></td><td>{e.type}<small>{e.grade||'グレード不明'}・{e.day}日目・{e.riderClass}</small></td>
      <td><b>{e.bank.mark}</b> {e.bank.n}走<small>1着 {e.bank.first}・2着 {e.bank.second}・3着 {e.bank.third}</small></td>
      <td>{WATCH_AXES.map(axis=><small key={axis}>{WATCH_AXIS_NAMES[axis]}：{e.others[axis].n?e.others[axis].mark:'未評価'} ／ {e.others[axis].n}走</small>)}</td>
      <td>{comparisonLabel(e.comparison)}</td><td>{e.line?.join('―')??'未確認'}{e.linePosition&&<small>{e.linePosition}番目</small>}</td><td>{watchFinish(e)}</td>
     </tr>)}</tbody></table></div>
    </details>
   </>:<p className="marks-foot">この選手×バンクの前日までの該当記録はありません。</p>)}
  </article>)}</div>
  {currentLoad?.status==='ready'&&!cards.length&&<p className="marks-foot">今回の該当選手と、出走選手のこのバンクでの前日までの該当記録はありません。</p>}
  <details className="bank-watch-about"><summary>台帳の作成条件・収録範囲</summary>
   <p>{index.counts.riders.toLocaleString()}選手・選手×バンク {index.counts.profiles.toLocaleString()}組・延べ{index.counts.events.toLocaleString()}出走。保存台帳は{index.periodStart}〜{index.periodEnd}の観測です。作成時の成績集計は{index.historyStart}開始・限定なし。</p>
   <p>上の履歴は対象レースの前日までの記録だけを表示します。今回の印は現在の指定条件で再計算し、保存台帳の条件とは分けて確認します。入着しなかった例も含みます。</p>
  </details>
 </section>;
}
