'use client';
import {useEffect,useState} from 'react';
import type {Entry,Race} from '@/lib/bank';
import {sameOddsRoster,shouldRefreshOdds,type RaceOdds} from '@/lib/race-odds';

const time=(value:string)=>new Date(value).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
export default function RaceOddsPanel({race,onMarket}:{race:Race;onMarket:(market:RaceOdds|null)=>void}){
 const [market,setMarket]=useState<RaceOdds|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 const raceId=race.id,raceDate=race.date,roster=JSON.stringify(race.entries??[]);
 const [first,setFirst]=useState(0),[view,setView]=useState<'matrix'|'popular'>('matrix');
 useEffect(()=>{
  const ctrl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  setLoading(true);setError('');
  async function load(){
   try{
    const response=await fetch(`/api/odds?id=${raceId}`,{signal:ctrl.signal,cache:'no-store'});
    if(!response.ok){const failure=await response.json() as {error?:string};throw Error(failure.error||'オッズを取得できませんでした');}
    const data=await response.json() as RaceOdds;
    if(ctrl.signal.aborted)return;
    if(!sameOddsRoster(data,raceId,JSON.parse(roster) as Entry[]))throw Error('指定レースの出走選手とオッズが一致しません。出走表を再取得してください');
    setMarket(data);onMarket(data);setError('');setLoading(false);
    if(shouldRefreshOdds(data,raceDate))timer=setTimeout(load,60000);
   }catch(e){if(!ctrl.signal.aborted){setLoading(false);setError(e instanceof Error?e.message:'オッズを取得できませんでした');}}
  }
  void load();return()=>{ctrl.abort();clearTimeout(timer);};
 // The parent keys this panel by race ID. Statistics filters do not refetch odds.
 },[raceId,raceDate,roster,refresh,onMarket]);
 const current=sameOddsRoster(market,race.id,race.entries??[])?market:null;
 const entries=(race.entries??[]).filter(e=>!e.absent),selected=entries.some(e=>e.car===first)?first:entries[0]?.car;
 const others=entries.filter(e=>e.car!==selected);
 const ranked=Object.entries(current?.odds??{}).sort(([ka,a],[kb,b])=>a-b||ka.localeCompare(kb));
 function download(){if(!current)return;const rows=[['レースID','券種','組番','オッズ（倍）','公開元更新時刻','取得時刻','確定オッズ','出典'],...ranked.map(([key,odds])=>[race.id,'3連単',key,odds,current.observedAt??'',current.fetchedAt,current.confirmed?'はい':'未確認',current.source])];const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(c=>'"'+String(c).replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`haruq_${race.id}_trifecta_odds.csv`;a.click();URL.revokeObjectURL(url);}
 return <section className="race-odds-panel" aria-label="3連単オッズ">
  <div className="line-heading"><h3>3連単オッズ <span>{current?.confirmed?'確定オッズ':current?.status==='unavailable'?'オッズ未公開':current?'取得時点':'取得中'}</span></h3><button className="outline-button" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>オッズを再取得</button></div>
  {loading&&<p role="status">3連単オッズを取得しています…</p>}
  {error&&<p className="odds-error" role="alert">{error}{current?'。前回取得分を表示しています。':'。再取得ボタンで確認できます。'}</p>}
  {current&&<>
   <p className="odds-meta">公開元更新：{current.observedAt?time(current.observedAt):'時刻未確認'} ／ 取得：{time(current.fetchedAt)}（日本時間）</p>
   <p className="marks-foot">取得 {ranked.length} / {current.expected}組{current.status==='partial'?'（一部未取得）':''}。{current.confirmed?'公開元で確定と表示されたオッズです。':'取得時点のオッズです。発売中は変動します。'}{shouldRefreshOdds(current,race.date)?'画面を開いている間は1分ごとに更新します。':''}</p>
   {current.status==='unavailable'&&<p role="status">3連単オッズはまだ公開されていないか、取得できていません。未取得を0倍として扱いません。</p>}
   <div className="odds-toolbar"><div className="odds-views" aria-label="オッズ表示形式"><button className={view==='matrix'?'active':''} aria-pressed={view==='matrix'} onClick={()=>setView('matrix')}>オッズ表</button><button className={view==='popular'?'active':''} aria-pressed={view==='popular'} onClick={()=>setView('popular')}>オッズの低い順</button></div><button className="outline-button" disabled={!ranked.length} onClick={download}>オッズCSV</button></div>
   {view==='matrix'?<>
    <p className="marks-foot">1着を選択 → 列が2着、行が3着です。数値の単位は倍です。</p>
    <div className="odds-first" aria-label="オッズ表の1着選手">{entries.map(e=><button key={e.car} className={selected===e.car?'active':''} aria-pressed={selected===e.car} onClick={()=>setFirst(e.car)}><span className={'car mini car-'+e.car}>{e.car}</span>{e.name}</button>)}</div>
    <div className="table-wrap odds-matrix"><table><caption>1着 {selected}番 {entries.find(e=>e.car===selected)?.name} ／ 2着（列）×3着（行）</caption><thead><tr><th>3着 ↓ ／ 2着 →</th>{others.map(e=><th key={e.car}><span className={'car mini car-'+e.car}>{e.car}</span><small>{e.name}</small></th>)}</tr></thead><tbody>{others.map(third=><tr key={third.car}><th scope="row"><span className={'car mini car-'+third.car}>{third.car}</span><small>{third.name}</small></th>{others.map(second=><td key={second.car} aria-label={`${selected}-${second.car}-${third.car} ${second.car===third.car?'対象外':current.odds[`${selected}-${second.car}-${third.car}`]===undefined?'未取得':current.odds[`${selected}-${second.car}-${third.car}`]+'倍'}`}>{second.car===third.car?<span className="muted">／</span>:current.odds[`${selected}-${second.car}-${third.car}`]?.toLocaleString('ja-JP',{minimumFractionDigits:1,maximumFractionDigits:1})??'—'}</td>)}</tr>)}</tbody></table></div>
   </>:<div className="table-wrap odds-ranked"><table><caption>取得した3連単オッズ・低い順</caption><thead><tr><th>表示順</th><th>組番</th><th>オッズ（倍）</th></tr></thead><tbody>{ranked.map(([key,value],i)=><tr key={key}><td>{i+1}</td><td><strong>{key}</strong></td><td>{value.toLocaleString('ja-JP',{minimumFractionDigits:1,maximumFractionDigits:1})}</td></tr>)}</tbody></table></div>}
   <p className="marks-foot"><a href={current.source} target="_blank" rel="noreferrer">オッズの出典：Kドリームス ↗</a> · 「—」は未取得、「／」は同じ車番のため対象外です。</p>
  </>}
 </section>;
}
