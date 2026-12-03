import {summarize,type History,type Race} from './bank.ts';
import {matchesHistoryClass} from './race-type.ts';
export type RelationshipMode='opponent'|'differentLine'|'sameLine'|'behind';
export function relationshipStats(history:History[],race:Race,peerId:number,mode:RelationshipMode,tracks:string[],types:string[],start='2025-01-01',grade=false,targetClass?:string){
 const eligible=history.filter(h=>h[0]>=start&&h[0]<race.date&&(!grade||!!race.grade&&h[4]===race.grade)&&matchesHistoryClass(h[5],targetClass));
 const selected=eligible.filter(h=>{
  const peer=h[17]?.find(p=>p[0]===peerId);if(!h[6]||!peer?.[2])return false;
  return mode==='opponent'||(mode==='differentLine'?h[16]!=null&&!h[16].includes(peerId):mode==='behind'?h[15]===peerId:h[16]?.includes(peerId)===true);
 });
 const stats=summarize(selected,race,{track:false,type:false,day:false},tracks,types,start,grade);
 let ahead=0,behind=0,tied=0,uncomparable=0,bothTop3=0;
 for(const h of selected){const peer=h[17]!.find(p=>p[0]===peerId)!;if(h[9]!==null&&peer[1]!==null){if(h[9]<peer[1])ahead++;else if(h[9]>peer[1])behind++;else tied++;if(h[9]<=3&&peer[1]<=3)bothTop3++;}else uncomparable++;}
 const compared=ahead+behind+tied;
 return {...stats,history:selected,ahead,behind,tied,uncomparable,compared,aheadPct:compared?100*ahead/compared:null,bothTop3,bothTop3Pct:stats.starts?100*bothTop3/stats.starts:null,secondThirdPct:stats.starts?100*(stats.second+stats.third)/stats.starts:null,relationshipKnownStarts:eligible.filter(h=>h[6]&&(mode==='opponent'?h[17]!==undefined:h[16]!=null)).length,relationshipUnknownStarts:eligible.filter(h=>h[6]&&(mode==='opponent'?h[17]===undefined:h[16]==null)).length};
}
