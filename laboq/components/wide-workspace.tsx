'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import type {History,Race,RiderTactics} from '@/lib/bank';
import {RefreshCw} from 'lucide-react';
import LearnedVetoPanel from './learned-veto-panel';
import {buildLinkedTickets,LINKED_MARKETS,type LinkedMarket} from '@/lib/wide-dokan/linked-tickets';
import {exclusiveSynthetic,settleVehicleTickets,ticketKey,type VehicleTicket} from '@/lib/seven-markets';
import {wideResultTotals} from '@/lib/wide-dokan/official';
import streakStudy from '@/research/wide_streak_results.json';
import markStudy from '@/research/wide_mark_recommendation_results.json';
import {wideMarkAxes,wideMarkFeatures,type MarkCatalog} from '@/lib/wide-dokan/mark-features';
import {trifectaProfiles,type TrifectaProfiles} from '@/lib/wide-dokan/trifecta-order';
import {calibratedTopThreeRates,podiumModel} from '@/lib/wide-dokan/portfolio';
import {METHODS,streakPairs,type Method,type VenueRace} from '@/lib/wide-dokan/streak';
import {archivedWideResult,evaluateWideVenue,WIDE_VIRTUAL_STAKE,type ArchivedWide} from '@/lib/wide-dokan/replay';
const STUDY_METHOD=streakStudy.winner as Method;
const STUDY_LEGS=Math.max(...streakStudy.methods[STUDY_METHOD].map(period=>period.longest));
import {useWideStatus} from './wide-state';

const format=new Intl.NumberFormat('ja-JP');
const yen=(value:number)=>format.format(value)+'円';
const errorText=(error:unknown)=>error instanceof Error?error.message:String(error);
const outcomeNames:Record<string,string>={hit:'的中',miss:'不的中',refunded:'取消・返還',special:'特払い',unresolved:'未確定・照合不可'};


const marketLabels={wide:'ワイド',quinella:'2車複',trio:'3連複',exacta:'2車単',trifecta:'3連単'} as const;
type MarketView=keyof typeof marketLabels;

type AnalysisProps={race:Race|null;venueRaces?:Race[];catalog?:MarkCatalog&{riders:{id:number;rider_key:string}[]};date?:string;track?:string;onRefresh?:()=>void};

export function WideWorkspace(props:AnalysisProps){
 const state=useWideStatus();
 if(state.tab==='過去検証')return <section className="filter-card wide-panel"><RecommendationStudy/><ArchivedRolloverStudy/></section>;
 return <Analysis {...props}/>;
}

type TicketResult={pair:string;stake:number;payout:number|null;outcome:string};

function formatWideOdds({low,high}:{low:number;high:number}){
 return low===high?`${low.toFixed(1)}倍`:`${low.toFixed(1)}〜${high.toFixed(1)}倍`;
}

function HitMark(){
 return <span className="wide-hit-badge">✓ 的中</span>;
}

function RaceBalance({title,rows}:{title:string;rows:TicketResult[]}){
 const {stake,payout,profit}=wideResultTotals(rows);
 return <section aria-label={title}>
  <h3>{title}</h3>
  <div className="table-wrap"><table><thead><tr><th>組番</th><th>結果判定</th><th>投資</th><th>払戻</th><th>収支</th></tr></thead><tbody>
   {rows.map(row=><tr key={row.pair} className={row.outcome==='hit'?'wide-hit-row':undefined}><td>{row.pair}</td><td>{row.outcome==='hit'?<HitMark/>:<strong>{outcomeNames[row.outcome]}</strong>}</td><td>{yen(row.stake)}</td><td>{row.payout===null?'—':yen(row.payout)}</td><td>{row.payout===null?'—':yen(row.payout-row.stake)}</td></tr>)}
  </tbody></table></div>
  <p>投資合計 {yen(stake)} ／ 払戻合計 {payout===null?'未確定':yen(payout)} ／ <strong>レース収支 {profit===null?'未確定':yen(profit)}</strong></p>
 </section>;
}

function VenueBalance({title,count,stake,payout,hits,graded}:{title:string;count:string;stake:number;payout:number|null;hits:number;graded:number}){
 const profit=payout===null?null:payout-stake;
 const rate=stake>0&&payout!==null?(100*payout/stake).toFixed(1)+'%':'—';
 const hitRate=graded>0?(100*hits/graded).toFixed(1)+'%':'—';
 const tone=profit===null||profit===0?'':profit>0?' positive':' negative';
 return <div className="wide-venue-balance-group">
  <h3>{title} <small>{count}</small></h3>
  <div className="day-balance-cards">
   <div className={'day-balance-net'+tone}><small>収支</small><strong>{profit===null?'未確定':(profit>0?'+':'')+yen(profit)}</strong></div>
   <div><small>回収率</small><strong>{rate}</strong></div>
   <div><small>的中率{graded>0&&`（${hits}/${graded}R）`}</small><strong>{hitRate}</strong></div>
   <div><small>投資</small><strong>{yen(stake)}</strong></div>
   <div><small>払戻</small><strong>{payout===null?'未確定':yen(payout)}</strong></div>
  </div>
 </div>;
}

function Analysis({race,venueRaces=[],catalog,date,track,onRefresh}:AnalysisProps){
 const {setHitRaceKeys,setMissedRaceKeys,setRecommendedRaceKeys}=useWideStatus();
 const id=race?.id??'';
 const [data,setData]=useState<{key:string;rows:VenueRace[];error:string}|null>(null);
 const [archive,setArchive]=useState<{date:string;records:ArchivedWide}|null>(null);
 const [addSameLine,setAddSameLine]=useState(false);
 const [marketView,setMarketView]=useState<MarketView>('wide');
 const [models,setModels]=useState<{key:string;basePlans:Record<string,string[]>;expandedPlans:Record<string,string[]>;recommended:Set<string>;
  contexts:Record<string,{card:Race;axes:ReturnType<typeof wideMarkAxes>;trifecta:TrifectaProfiles;rates:ReturnType<typeof calibratedTopThreeRates>}>}|null>(null);
 const histories=useRef(new Map<number,Promise<History[]>>());
 const key=`${date}/${track}`;
 useEffect(()=>{
  if(!date||!track||!venueRaces.length)return;
  const ctrl=new AbortController();
  setData(null);
  fetch(`/api/wide-day?date=${date}&track=${encodeURIComponent(track)}`,{signal:ctrl.signal,cache:'no-store'}).then(async response=>{
   if(!response.ok)throw Error('公開結果・オッズを取得できませんでした');
   const value=await response.json() as {rows:VenueRace[]};
   if(!ctrl.signal.aborted)setData({key,rows:value.rows,error:''});
  }).catch(error=>{if(!ctrl.signal.aborted)setData({key,rows:[],error:errorText(error)});});
  return ()=>ctrl.abort();
 },[date,track,key,venueRaces]);
 useEffect(()=>{
  if(!date||date<'2025-01-01'||date>'2026-06-30')return;
  const ctrl=new AbortController();
  fetch(`/data/wide-streak/${date}.json`,{signal:ctrl.signal}).then(async response=>{
   const records=response.ok?await response.json() as ArchivedWide:{};
   if(!ctrl.signal.aborted)setArchive({date,records});
  }).catch(()=>{});
  return ()=>ctrl.abort();
 },[date]);
 const venueData=data?.key===key?data:null;
 useEffect(()=>{
  if(!catalog||!venueRaces.length)return;
  let cancelled=false;
  const ids=new Map(catalog.riders.map(rider=>[rider.rider_key,rider.id]));
  function historyFor(id:number){
   const cached=histories.current.get(id);
   if(cached)return cached;
   const pending=fetch(`/data/riders/${id}.json?v=12`).then(async response=>{
    if(!response.ok)throw Error('選手実績を取得できませんでした');
    return await response.json() as History[];
   }).catch(()=>{histories.current.delete(id);return [];});
   histories.current.set(id,pending);
   return pending;
  }
  void Promise.all(venueRaces.map(async meta=>{
   const liveCard=venueData?.rows.find(row=>row.race.id===meta.id)?.race;
   const card=meta.entries?{...meta,lines:meta.lines??liveCard?.lines}:liveCard??meta;
   const records=await Promise.all((card.entries??[]).map(async entry=>{
    const rider=entry.id??ids.get(entry.key);
    return {entry,history:rider===undefined?[]:await historyFor(rider)};
   }));
   const tactics=new Map<number,RiderTactics>();
   for(const entry of card.entries??[]){
    const published=liveCard?.entries?.find(rider=>rider.car===entry.car&&rider.key===entry.key);
    const profile=published?.tactics??entry.tactics;
    if(profile)tactics.set(entry.car,profile);
   }
   const axes=wideMarkAxes(card,records,catalog);
   const podiums=podiumModel(card,records);
   const basePairs=streakPairs(podiums,STUDY_METHOD,tactics);
   const pairs=streakPairs(podiums,STUDY_METHOD,tactics,card.lines);
   const features=basePairs.length===2?wideMarkFeatures(card,records,basePairs,catalog,axes):null;
   const recommended=features!==null&&markStudy.two.leader.conditions.every(condition=>features.race.has(condition));
   return {id:meta.id,basePairs,pairs,recommended,card,axes,rates:calibratedTopThreeRates(podiums),trifecta:trifectaProfiles(card,records,catalog.types)};
  })).then(entries=>{
   if(cancelled)return;
   setModels({key,basePlans:Object.fromEntries(entries.map(entry=>[entry.id,entry.basePairs])),
    expandedPlans:Object.fromEntries(entries.map(entry=>[entry.id,entry.pairs])),
    contexts:Object.fromEntries(entries.map(({id,card,axes,trifecta,rates})=>[id,{card,axes,trifecta,rates}])),
    recommended:new Set(entries.filter(entry=>entry.recommended).map(entry=>entry.id))});
  });
  return ()=>{cancelled=true;};
 },[key,venueRaces,venueData,catalog]);
 const plans=models?.key===key?(addSameLine?models.expandedPlans:models.basePlans):null;
 const recommendedRaces=models?.key===key?models.recommended:null;
 const recommendedKeys=recommendedRaces?[...recommendedRaces].join(','):'';
 useEffect(()=>{setRecommendedRaceKeys(recommendedKeys);},[recommendedKeys,setRecommendedRaceKeys]);
 const dayRows=useMemo(()=>venueRaces.map(meta=>{
  const live=venueData?.rows.find(row=>row.race.id===meta.id);
  const stored=archive?.date===date?archivedWideResult(meta,archive?.records??{}):null;
  const result=live?.result&&stored&&live.result.status!=='cancelled'&&live.result.status==='confirmed'?
   {...live.result,markets:{...live.result.markets,wide:stored.markets.wide}}:live?.result??stored;
  return {race:live?.race??meta,deadline:live?.deadline??null,result,odds:live?.odds??null,markets:live?.markets};
 }),[venueRaces,venueData,archive,date]);
 const replay=evaluateWideVenue(venueRaces,plans,dayRows);
 const picked=replay.rows.find(row=>row.id===id);
 const currentContext=models?.key===key?models.contexts[id]:undefined;
 const currentRow=dayRows.find(row=>row.race.id===id);
 const official=currentRow?.result??null;
 const linkedRows=useMemo(()=>dayRows.map(row=>{
  const raceId=row.race.id;
  const context=models?.key===key?models.contexts[raceId]:null;
  if(!context||!plans?.[raceId]?.length)return null;
  const formations=buildLinkedTickets(context.card,context.axes,plans[raceId],row.markets??undefined,context.trifecta,models?.basePlans[raceId]);
  const tickets={...formations,trio:formations.trio.flatMap(group=>group.tickets),trifecta:formations.trifecta.flatMap(group=>group.tickets)};
  const settle=(kind:LinkedMarket)=>{
   const entries=tickets[kind];
   return entries.length&&row.result?.markets[kind]?.status!=='not_offered'?settleVehicleTickets(entries,row.result,raceId):null;
  };
  return {id:raceId,formations,settlements:{quinella:settle('quinella'),trio:settle('trio'),exacta:settle('exacta'),trifecta:settle('trifecta')}};
 }),[dayRows,models,key,plans]);
 const linked=linkedRows.find(row=>row?.id===id);
 const hits=new Set<string>();
 for(const row of dayRows){
  const result=row.result;
  if(result?.status!=='confirmed')continue;
  const wide=result.markets.wide;
  if(wide.status!=='confirmed'||wide.allRefund)continue;
  const winningPairs=new Set(wide.payouts.filter(p=>!p.key.split('-').some(car=>wide.refundCars.includes(Number(car)))).map(p=>p.key));
  if(plans?.[row.race.id]?.some(pair=>winningPairs.has(pair)))hits.add(row.race.id);
 }
 const hitKeys=[...hits].sort().join(',');
 useEffect(()=>{setHitRaceKeys(hitKeys);},[hitKeys,setHitRaceKeys]);
 const missedKeys=replay.rows.filter(row=>row.missed).map(row=>row.id).join(',');
 useEffect(()=>{setMissedRaceKeys(missedKeys);},[missedKeys,setMissedRaceKeys]);
 const finishes=official?.finishes.filter(f=>f.rank!==null&&f.rank<=3).sort((a,b)=>a.rank!-b.rank!);
 const activeMarket=marketView==='wide'?currentRow?.odds:currentRow?.markets?.[marketView];
 const activeSettlement=marketView==='wide'?null:linked?.settlements[marketView];
 const activeTickets:VehicleTicket[]=marketView==='wide'?(picked?.pairs??[]).map(pair=>({kind:'wide',key:pair,unit:WIDE_VIRTUAL_STAKE})):activeSettlement?.rows??[];
 const activeHits=new Set(marketView==='wide'?picked?.result?.rows.filter(row=>row.outcome==='hit').map(row=>row.pair):
  activeSettlement?.rows.filter(row=>row.status==='hit').map(row=>row.key));
 const quoteList=activeTickets.flatMap(ticket=>activeMarket?.quotes[ticket.key]?[activeMarket.quotes[ticket.key]]:[]);
 const synthetic=marketView!=='wide'&&quoteList.length===activeTickets.length?exclusiveSynthetic(marketView,quoteList):null;
 const linkedTrioKeys=new Set(linked?.formations.trifecta.flatMap(group=>group.tickets.map(ticket=>ticketKey('trio',ticket.key.split('-').map(Number)))));
 const drawTickets=(tickets:(VehicleTicket&{reasons?:string[]})[])=><ul className="ticket-grid">{tickets.map(ticket=>{
  const quote=activeMarket?.quotes[ticket.key];
  return <li key={ticket.key} className={activeHits.has(ticket.key)?'is-hit':undefined}>
   <strong>{ticket.key}</strong><span>{quote?formatWideOdds(quote):'オッズ未取得'}</span>
   {activeHits.has(ticket.key)&&<HitMark/>}
   {marketView==='trifecta'&&ticket.reasons?.[0]&&<small>{ticket.reasons[0]}</small>}
   {marketView==='trio'&&linkedTrioKeys.has(ticket.key)&&<small>3連単にも同じ3人</small>}
  </li>;
 })}</ul>;
 return <section className="wide-panel race-desk">
  {!race?<p>開催日・競輪場からレースを選んでください。</p>:<>
   <header className="race-desk-header"><div>
    <div className="race-desk-meta">{race.date} <span>{race.grade||'格不明'}</span> <span>{race.day}日目</span></div>
    <h2>{race.track.replace('競輪','')} <strong>{race.no}R</strong></h2><p>{race.type}</p>
   </div><button type="button" className="outline-button race-refresh" onClick={onRefresh}><RefreshCw size={16}/> 更新</button></header>
   <div className="finish-strip"><strong>結果</strong>
    {official?.status==='cancelled'?<span>レース中止</span>:official?.status==='confirmed'&&finishes?.length?
     <ol>{finishes.map(f=><li key={f.car}><small>{f.rank}着</small><span className={'car car-'+f.car}>{f.car}</span><span>{f.name}</span></li>)}</ol>:
     <span>未確定・確認待ち</span>}
   </div>
   <div className="market-switch" role="group" aria-label="券種">
    {(Object.keys(marketLabels) as MarketView[]).map(kind=>{
     const won=kind==='wide'?hits.has(id):linked?.settlements[kind]?.rows.some(row=>row.status==='hit');
     return <button key={kind} type="button" aria-pressed={marketView===kind} onClick={()=>setMarketView(kind)}>
      <strong>{marketLabels[kind]}</strong>
      {kind==='wide'&&recommendedRaces?.has(id)&&<span className="market-recommendation">★ おすすめ</span>}
      {won&&<span className="is-hit">✓ 的中</span>}
     </button>;
    })}
   </div>
   <section className="market-body" aria-label={marketLabels[marketView]+'の買い目'}>
    <div className="market-heading"><h3>{marketLabels[marketView]} <small>{activeTickets.length}点</small></h3>
     {!!activeHits.size&&<span className="market-status is-hit">✓ 的中</span>}
    </div>
    {marketView==='wide'&&<button type="button" className="outline-button" aria-pressed={addSameLine} onClick={()=>setAddSameLine(value=>!value)}>同ラインのワイド追加 {addSameLine?'オン':'オフ'}</button>}
    {activeTickets.length>0?<><p>仮想投資 {yen(activeTickets.reduce((sum,ticket)=>sum+ticket.unit,0))}{synthetic&&' ／ 合成オッズ '+formatWideOdds(synthetic)}</p>
     {marketView==='trifecta'&&!!linked?.formations.trifecta.length&&<p><strong>{linked.formations.trifecta.map(group=>group.reason).join(' ／ ')}</strong></p>}
     {(marketView==='trio'||marketView==='trifecta')&&linked?linked.formations[marketView].map(group=><div className="market-formation-group" key={group.slots.map(slot=>slot.join('-')).join('/')}>
      <p><strong>{marketView==='trifecta'?group.slots.map((slot,index)=>(index+1)+'着 '+slot.join('・')).join(' ／ '):group.slots.map(slot=>slot.join('・')).join(' × ')}</strong>{marketView==='trio'&&<> ／ {group.reason}</>}</p>{drawTickets(group.tickets)}
     </div>):drawTickets(activeTickets)}
    </>:<p>{!plans?'買い目を計算中…':activeMarket?.status==='not_offered'||official?.markets[marketView]?.status==='not_offered'?'発売なし':'買い目を組めません。'}</p>}
    {activeTickets.length>0&&activeMarket?.phase==='final'&&<p><small>確定オッズによる事後試算</small></p>}
    {marketView==='wide'&&picked?.result&&<RaceBalance title="ワイドの仮想収支" rows={picked.result.rows}/>}
    {(marketView==='exacta'||marketView==='quinella')&&
     <LearnedVetoPanel kind={marketView} race={currentContext?.card??race}
      tickets={activeTickets} market={currentRow?.markets?.[marketView]} expanded={addSameLine}/>}
    {activeSettlement&&<RaceBalance title={marketLabels[marketView]+'の仮想収支'} rows={activeSettlement.rows.map(row=>({pair:row.key,stake:row.stake,payout:row.paid,outcome:row.status}))}/>}
    {marketView==='trifecta'&&<details><summary>3連単の根拠</summary>
     <p>2026年7月以降は、出走選手が5〜9人のレースで、基本のワイド2点の3人に、過去の3着内実績から選んだ1人を加えます。ラインと実力差からワイド軸の着順を1つか2つ選び、各案で同じ相手3人を使います。2026年6月以前のレースでは3連複から組み立てます。</p>
    </details>}
    {marketView==='wide'&&<details><summary>買い目の根拠</summary>
     <p>ラボキュー独自の3連対率で選手を並べ、3位を軸に1位・2位へ基本のワイド2点を組みます。同系統の相手は次の順位の相手に替えます。同ラインの追加をオンにすると、相手2人が同じラインのレースで相手同士のワイドを1点加えます。仮想投資は1点{yen(WIDE_VIRTUAL_STAKE)}です。</p>
     {!!currentContext?.rates.length&&<div className="table-wrap"><table>
      <thead><tr><th>評価順位</th><th>車番・選手</th><th>補正後の3着内確率</th></tr></thead>
      <tbody>{currentContext.rates.map(({car,probability},index)=><tr key={car}>
       <td>{index+1}位</td><td>{car} {currentContext.card.entries?.find(entry=>entry.car===car)?.name}</td><td>{(100*probability).toFixed(1)}%</td>
      </tr>)}</tbody>
     </table></div>}
     {recommendedRaces?.has(id)&&<p>基本の2点で、軸が同ライン役割で△、かつ4項目のうち2項目以上で◎か○のレースをおすすめとしています。</p>}
    </details>}
   </section>
  </>}
  {date&&track&&<details className="market-body" open={marketView==='wide'}>
   <summary>{track.replace('競輪','')}の開催日別 仮想収支・的中率</summary>
   <p>{date}</p>
   <VenueBalance title="ワイドの仮想収支" count={replay.settled+'R'} stake={replay.stake} payout={replay.settled?replay.payout:null} hits={replay.hits} graded={replay.graded}/>
   {LINKED_MARKETS.map(kind=>{
    const settlements=linkedRows.flatMap(row=>row?.settlements[kind]?[row.settlements[kind]]:[]);
    const settled=settlements.filter(row=>row.paid!==null);
    const graded=settled.filter(row=>row.rows.some(ticket=>ticket.status!=='refunded'));
    const hits=graded.filter(row=>row.rows.some(ticket=>ticket.status==='hit')).length;
    return <div key={kind}><VenueBalance title={marketLabels[kind]+'の仮想収支'} count={settled.length+'R'}
     stake={settled.reduce((sum,row)=>sum+row.stake,0)} payout={settled.length?settled.reduce((sum,row)=>sum+(row.paid??0),0):null} hits={hits} graded={graded.length}/>
     {settlements.length>settled.length&&<p><small>未確定・照合不可 {settlements.length-settled.length}R</small></p>}
    </div>;
   })}
   {replay.pending>0&&<p>ワイドの未確定・照合不可 {replay.pending}R</p>}
   {venueData?.error&&<p>{venueData.error}</p>}
  </details>}
 </section>;
}

function RecommendationStudy(){
 const percent=(value:number|null)=>value===null?'—':(100*value).toFixed(1)+'%';
 const candidates=[
  {label:'ワイド2点を絞る',rule:markStudy.two.leader.conditions.join(' ＋ '),...markStudy.two},
  {label:'既存の2点から選ぶ',rule:markStudy.one.leader.conditions.join(' ＋ '),...markStudy.one},
  {label:'印からワイド1点を作る',rule:'同ライン役割の○と▲が同じライン',...markStudy.direct},
 ];
 return <section>
  <h2>出走表と印によるおすすめ検証</h2>
  <p>9,435レースの公式払戻で比較しました。2025年と2026年1〜3月で条件を選び、2026年4〜6月に固定して検証しました。</p>
  <p>この集計は3着内実績だけで買い目を生成した方式の成績です。画面のおすすめには、当時の最上位条件を現在の買い目に適用しています。最高払戻1件を除いた回収率は、3期間とも100%を下回りました。</p>
  <div className="table-wrap"><table><thead><tr><th>方式・条件</th><th>期間</th><th>対象</th><th>回収率</th><th>最高払戻を除いた回収率</th><th>黒字の開催場日</th></tr></thead><tbody>
   {candidates.flatMap(row=>[row.leader.train,row.leader.validation,row.test].map((period,i)=><tr key={row.label+i}><td>{row.label}<br/>{row.rule}</td><td>{markStudy.periods[i]}</td><td>{period.n}件</td><td>{percent(period.roi)}</td><td>{percent(period.withoutTop)}</td><td>{period.positive}/{period.days}日</td></tr>))}
  </tbody></table></div>
 </section>;
}

function ArchivedRolloverStudy(){
 const example=streakStudy.methods[STUDY_METHOD].find(period=>period.longest===STUDY_LEGS)!;
 return <section>
  <h2>ワイド1〜3点の連続コロガシ比較</h2>
  <p>以下は買い目方式の選定に使った過去の比較です。同じ競輪場・同じ日を1,000円からレース順に試算。払戻が投資を上回った連続回数で比較しました。資料不足は連続を切っています。</p>
  <p>比較可能 {format.format(streakStudy.coverage.comparable)}R。2025年は主にF1の保存払戻、2026年前半はF2・G3も含みます。</p>
  <div className="table-wrap"><table><thead><tr><th>買い方</th><th>2025年 最長</th><th>2026年1〜6月 最長</th><th>全試算収支</th></tr></thead><tbody>
   {Object.entries(streakStudy.methods).map(([method,periods])=><tr key={method}><td>{METHODS[method as Method]}</td><td>{periods[0].longest}連続</td><td>{periods[1].longest}連続</td><td>{yen(periods.reduce((n,p)=>n+p.net,0))}</td></tr>)}
  </tbody></table></div>
  <h3>{example.example[0].date} {example.example[0].track} · {STUDY_LEGS}連続の内訳</h3>
  <div className="table-wrap"><table><thead><tr><th>レース</th><th>組番・投資</th><th>払戻</th><th>残高</th></tr></thead><tbody>
   {example.example.map(row=><tr key={row.id}><td>{row.no}R</td><td>{row.tickets.map(ticket=>ticket.pair+' '+yen(ticket.stake)).join(' ／ ')}</td><td>{yen(row.returned)}</td><td>{yen(row.balance)}</td></tr>)}
  </tbody></table></div>
 </section>;
}
