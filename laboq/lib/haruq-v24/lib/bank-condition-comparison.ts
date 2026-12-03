import {summarize,validDate,type Entry,type History,type Race} from './bank.ts';
import {matchesHistoryClass} from './race-type.ts';
import {BANK_GEOMETRIES,BANK_PERIODS} from './bank-condition-data.ts';

export type BankGeometry={code:string;track:string;straightM:number;centerArcseconds:number;straightArcseconds:number;checkedOn:string;sourceVerification:string;sources:{url:string;label:string}[];notes:string[]};
export type BankPeriod={code:string;id:string;from:string;through:string;straightM:number;centerArcseconds:number;straightArcseconds:number;sources:{url:string;supports:string}[]};
export type BankConditionState='documented_configuration'|'historical_period_unverified'|'outside_evidence_window'|'unknown_track'|'invalid_date';
export type BankInput={entry:Entry;history:History[];matched:boolean};
export const BANK_GEOMETRY_CHECKED_ON='2026-11-04';
export function geometryFor(track:string):BankGeometry|null{
 return BANK_GEOMETRIES.find(g=>g.track===track)??null;
}
export function bankConditionAt(track:string,date:string){
 const reference=geometryFor(track);
 if(!validDate(date))return {reference,historical:null,state:'invalid_date' as BankConditionState};
 if(!reference)return {reference:null,historical:null,state:'unknown_track' as BankConditionState};
 if(date>reference.checkedOn)return {reference,historical:null,state:'outside_evidence_window' as BankConditionState};
 const pp=BANK_PERIODS.filter(p=>p.code===reference.code&&p.from<=date&&date<=p.through);
 if(pp.length>1)throw Error('バンク仕様の適用期間が重複しています');
 const period=pp[0];
 if(period&&(period.straightM!==reference.straightM||period.centerArcseconds!==reference.centerArcseconds||period.straightArcseconds!==reference.straightArcseconds))throw Error('バンク台帳と期間資料の仕様が一致しません');
 return period?{reference,historical:reference,state:'documented_configuration' as BankConditionState}:{reference,historical:null,state:'historical_period_unverified' as BankConditionState};
}
export function geometryDifference(target:BankGeometry,other:BankGeometry){
 return {straightM:Math.round((other.straightM-target.straightM)*10)/10,centerArcseconds:other.centerArcseconds-target.centerArcseconds,straightArcseconds:other.straightArcseconds-target.straightArcseconds};
}
export function angleLabel(arcseconds:number){const n=Math.abs(arcseconds);return `${Math.floor(n/3600)}°${String(Math.floor(n%3600/60)).padStart(2,'0')}′${String(n%60).padStart(2,'0')}″`;}
export function angleDifferenceLabel(arcseconds:number){return `${arcseconds>0?'+':arcseconds<0?'−':'±'}${angleLabel(arcseconds)}`;}
export function atBank(input:BankInput,race:Race,bank:string,tracks:string[],types:string[],start:string,grade=false,sameClass=false){
 const eligible=input.matched?input.history.filter(h=>h[0]>=start&&h[0]<race.date&&h[11]!==race.id&&tracks[h[1]]===bank&&(!grade||(!!race.grade&&h[4]===race.grade))&&matchesHistoryClass(h[5],sameClass?input.entry.class:undefined)):[];
 const documented:History[]=[],unverified:History[]=[];
 for(const h of eligible)(bankConditionAt(bank,h[0]).historical?documented:unverified).push(h);
 const stats=(rows:History[])=>summarize(rows,race,{track:false,type:false,day:false},tracks,types,start,false);
 return {all:stats(eligible),documented:stats(documented),unverified:stats(unverified),history:eligible};
}
export function compareBanks(inputs:BankInput[],race:Race,otherTrack:string|null,tracks:string[],types:string[],start:string,grade=false,sameClass=false,documentedOnly=false){
 if(otherTrack===race.track)otherTrack=null;
 return inputs.map(input=>{
  const current=atBank(input,race,race.track,tracks,types,start,grade,sameClass);
  const other=otherTrack?atBank(input,race,otherTrack,tracks,types,start,grade,sameClass):null;
  return {entry:input.entry,matched:input.matched,current,other,currentStats:documentedOnly?current.documented:current.all,otherStats:other?(documentedOnly?other.documented:other.all):null};
 }).sort((a,b)=>(b.currentStats.starts+(b.otherStats?.starts??0))-(a.currentStats.starts+(a.otherStats?.starts??0))||a.entry.car-b.entry.car);
}
