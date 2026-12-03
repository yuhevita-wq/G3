'use client';
import {useEffect,useMemo,useState} from 'react';
import VenueDayBalance from '@/components/venue-day-balance';
import {waitingDayBalance,type DayBalanceRow} from '@/lib/venue-day-balance';
import type {History,Race} from '@/lib/bank';
import {LABOQ_RESEARCH_START} from '@/lib/laboq-research';
import {generateResearchView,researchView,researchViewSelectionKey,researchViewSnapshot,type ResearchViewId} from '@/lib/laboq-research-views';
import type {LaboqPurchaseStatus} from '@/lib/laboq-reference';
import {shouldRefreshOdds,type RaceOdds} from '@/lib/race-odds';
import type {RaceResult} from '@/lib/race-result';
import {raceHitLabel} from '@/lib/race-purchase-status';
type Catalog={tracks:string[];types:string[];riders:{id:number;rider_key:string}[]};
async function read<T>(url:string,signal:AbortSignal):Promise<T>{const res=await fetch(url,{signal,cache:url.startsWith('/api/')?'no-store':'default'});if(!res.ok)throw Error('取得できませんでした');return res.json() as Promise<T>;}
export default function RaceNumberSelector({races,selected,refresh,catalog,histories,current,onSelect,configId,unit}:{configId:ResearchViewId;unit:string;races:Race[];selected:string;refresh:number;catalog:Catalog|null;histories:Map<number,History[]>;current:LaboqPurchaseStatus|null;onSelect:(id:string)=>void}){
 const config=researchView(configId),selectionKey=researchViewSelectionKey(configId,unit),start=LABOQ_RESEARCH_START;
 const context=useMemo(()=>JSON.stringify([races,refresh,selectionKey]),[races,refresh,selectionKey]);
 const liveCurrent=current?.selectionKey===selectionKey&&current.start===start&&current.raceId===selected?current:null;
 const [observed,setObserved]=useState<{context:string;values:Record<string,LaboqPurchaseStatus>;settlements:Record<string,DayBalanceRow>}>({context:'',values:{},settlements:{}});
 const values=observed.context===context?observed.values:{},settlements=observed.context===context?observed.settlements:{};
 useEffect(()=>{
  if(!catalog||!races.length)return;
  const ctrl=new AbortController(),keyMap=new Map(catalog.riders.map(r=>[r.rider_key,r.id])),historyRequests=new Map<number,Promise<History[]>>(),completed=new Map<string,{snapshot:LaboqPurchaseStatus;refreshable:boolean}>();let timer:ReturnType<typeof setTimeout>|undefined;
  const publish=(value:LaboqPurchaseStatus,settlement:DayBalanceRow)=>{if(!ctrl.signal.aborted)setObserved(prior=>({context,values:{...(prior.context===context?prior.values:{}),[value.raceId]:value},settlements:{...(prior.context===context?prior.settlements:{}),[value.raceId]:settlement}}));};
  async function history(id:number){const cached=histories.get(id);if(cached)return cached;let request=historyRequests.get(id);if(!request){request=read<History[]>(`/data/riders/${id}.json?v=12`,ctrl.signal).then(rows=>{if(!ctrl.signal.aborted)histories.set(id,rows);return rows;}).catch(error=>{historyRequests.delete(id);throw error;});historyRequests.set(id,request);}return request;}
  async function observe(meta:Race){
   const waiting:LaboqPurchaseStatus={raceId:meta.id,start,status:'pending',synthetic:null,points:0,fetchedAt:null,confirmed:false,basis:'primary',message:'確認中',selectionKey,settlement:waitingDayBalance(meta)};publish(waiting,waiting.settlement);
   try{
    const card=meta.entries?.length?meta:await read<Race>(`/api/race?id=${meta.id}`,ctrl.signal);if(card.id!==meta.id||card.date!==meta.date||!card.entries?.length)throw Error('出走表が一致しません');
    let lines=card.lines??null;if(!lines?.length){try{const lineCard=await read<Race>(`/api/race?id=${meta.id}`,ctrl.signal);if(lineCard.id===meta.id&&lineCard.date===meta.date)lines=lineCard.lines??null;}catch{if(ctrl.signal.aborted)return;}}
    const inputs=await Promise.all(card.entries.map(async entry=>{const id=entry.id??keyMap.get(entry.key);return id===undefined?{entry,history:[],matched:false}:{entry:{...entry,id},history:await history(id),matched:true};}));
    const result=generateResearchView(inputs,{...card,lines},catalog!.tracks,catalog!.types,configId);
    const [priceResponse,resultResponse]=await Promise.allSettled([read<RaceOdds>(`/api/odds?id=${meta.id}`,ctrl.signal),read<RaceResult>(`/api/result?id=${meta.id}`,ctrl.signal)]);if(ctrl.signal.aborted)return;
    const market=priceResponse.status==='fulfilled'?priceResponse.value:null,raceResult=resultResponse.status==='fulfilled'?resultResponse.value:null;
    let snapshot=researchViewSnapshot({raceId:card.id,start,entries:inputs.map(x=>x.entry),tickets:result.tickets,market,raceResult,sClass:{race:{...card,lines},model:result.version,standard:false},unit:Number(unit)},configId,unit);
    if(priceResponse.status==='rejected'&&result.tickets.length>0)snapshot={...snapshot,status:'error',message:'未確認'};
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date()),refreshPrices=market?shouldRefreshOdds(market,card.date):card.date>=today,settlement=snapshot.settlement;
    const refreshResult=raceResult?.status==='pending'||((!raceResult||snapshot.hit?.status==='unknown'||settlement.status==='payout-missing'||settlement.status==='unknown')&&card.date>=today);
    completed.set(meta.id,{snapshot,refreshable:refreshPrices||refreshResult});publish(snapshot,settlement);
   }catch{if(ctrl.signal.aborted)return;const snapshot:LaboqPurchaseStatus={...waiting,status:'error',message:'未確認'},today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date());completed.set(meta.id,{snapshot,refreshable:meta.date>=today});publish(snapshot,{...waitingDayBalance(meta),status:'unknown',message:'取得失敗・再集計できます'});}
  }
  async function scan(){const queue=races.filter(r=>!completed.has(r.id)||completed.get(r.id)!.refreshable);let index=0;await Promise.all([0,1].map(async()=>{while(index<queue.length&&!ctrl.signal.aborted)await observe(queue[index++]);}));if(!ctrl.signal.aborted&&[...completed.values()].some(x=>x.refreshable))timer=setTimeout(()=>{void scan();},60000);}
  void scan();return()=>{ctrl.abort();clearTimeout(timer);};
 },[context,catalog,histories,races,start,configId,unit,selectionKey]);
 return <>
  <div className="race-grid" aria-label="レース番号・的中結果">{races.map(r=>{const status=liveCurrent?.raceId===r.id?liveCurrent:values[r.id],hit=status?.hit,isHit=hit?.status==='hit',empty=status?.message==='生成不可（0点）',label=empty?'生成不可':raceHitLabel(hit);return <button key={r.id} type="button" className={`race-button race-choice${selected===r.id?' active':''} result-${hit?.status??'unknown'}${isHit?' has-hit':''}`} onClick={()=>onSelect(r.id)} aria-pressed={selected===r.id} aria-label={`${r.no}R ${config.label} ${label} ${status?.points??0}点`} title={`${r.type}／${config.label}／${status?.points??0}点${status?.synthetic!==null&&status?.synthetic!==undefined?`／合成${status.synthetic.toFixed(2)}倍`:''}`}><span>{r.no}<small>R</small></span><span className={isHit?'race-choice-hit':'race-choice-status'}>{label}</span></button>;})}</div>
  {races.length>0&&<p className="race-recommendation-key"><strong className="race-hit-key">✓ 金色＝的中 ／ 灰色＝不的中</strong><span>{config.label}／{config.modeLabel}の買い目だけを確定結果と照合。個別表示と④全ての収支は区別します。</span><span>未確定・結果未確認・生成不可は不的中と区別します。</span></p>}
  <VenueDayBalance races={races} rows={liveCurrent?{...settlements,[liveCurrent.raceId]:liveCurrent.settlement}:settlements} start={start} unit={unit} basisLabel={`${config.label}／${config.modeLabel}`} onRefresh={()=>onSelect(selected||races[0]?.id)}/>
 </>;
}
