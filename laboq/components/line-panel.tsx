'use client';
import {useEffect,useState} from 'react';
import {type Race} from '@/lib/bank';
export type LineState={id:string;lines:number[][]|null;url?:string;loading:boolean};
export default function LinePanel({race,onChange}:{race:Race;onChange:(state:LineState)=>void}){
 const [state,setState]=useState<LineState>({id:'',lines:null,loading:true});
 useEffect(()=>{
  const publish=(next:LineState)=>{setState(next);onChange(next);};
  if(race.lines?.length){publish({id:race.id,lines:race.lines??null,url:race.url,loading:false});return;}
  const ctrl=new AbortController();publish({id:race.id,lines:null,loading:true});
  fetch(`/api/race?id=${race.id}`,{signal:ctrl.signal}).then(async res=>{if(!res.ok)throw Error('取得失敗');return res.json() as Promise<Race>;}).then(card=>{if(!ctrl.signal.aborted)publish({id:race.id,lines:card.lines??null,url:card.url,loading:false});}).catch(()=>{if(!ctrl.signal.aborted)publish({id:race.id,lines:null,loading:false});});
  return()=>ctrl.abort();
 },[race,onChange]);
 const current=state.id===race.id?state:{id:race.id,lines:null,loading:true};
 return <section className="line-panel" aria-label="ラインの並び"><div className="line-heading"><h3>ラインの並び<span>並び予想</span></h3>{current.url&&<a href={current.url} target="_blank" rel="noreferrer">出典を見る ↗</a>}</div>{current.lines?.length?<div className="line-groups">{current.lines.map((line,i)=><div className="line-group" key={i} aria-label={`${line.join('→')}${line.length===1?' 単騎':''}`}>{line.map((car,j)=><span className="line-rider" key={car}>{j>0&&<span className="line-arrow" aria-hidden="true">→</span>}<span className={'car car-'+car} title={race.entries?.find(e=>e.car===car)?.name}>{car}</span></span>)}{line.length===1&&<small>単騎</small>}</div>)}</div>:<p className="line-status" role="status">{current.loading?'並び情報を取得しています…':'並び情報を取得できませんでした。'}</p>}</section>;
}
