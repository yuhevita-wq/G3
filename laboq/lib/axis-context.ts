import type {History,Race} from './bank.ts';
import type {MarkInput} from './marks.ts';
import type {ExtraAxisId} from './axis-catalog.ts';
import {bankLength} from './rider-context.ts';
import {bankConditionAt} from './bank-condition-comparison.ts';
export type AxisContext=Partial<Record<ExtraAxisId,string|null>>;
export type Session='morning'|'day'|'night'|'midnight';
export const SESSION_NAMES:Record<Session,string>={morning:'モーニング',day:'昼',night:'ナイター',midnight:'ミッドナイト'};
const dayNumber=(date:string)=>Date.parse(date+'T00:00:00Z')/86400000;
export function intervalBand(days:number){return days<1?null:days<=3?'1〜3日':days<=7?'4〜7日':days<=14?'8〜14日':days<=28?'15〜28日':'29日以上';}
export function priorProfile(history:History[],date:string){
 const day=dayNumber(date),prior=history.filter(h=>h[0]<date&&h[6]===1),recent=prior.filter(h=>day-dayNumber(h[0])<=90),roles=recent.filter(h=>h[12]);
 const last=prior.reduce((d,h)=>h[0]>d?h[0]:d,'');
 return {strength:recent.length>=5?100*recent.filter(h=>h[9]===1||h[9]===2).length/recent.length:null,leaderType:roles.length>=5?(roles.filter(h=>h[12]==='lead').length/roles.length>=.5?'先頭50%以上':'先頭50%未満'):null,interval:last?intervalBand(day-dayNumber(last)):null};
}
export function validContextLines(race:Race){const active=race.entries?.filter(e=>!e.absent).map(e=>e.car)??[],flat=race.lines?.flat()??[];return active.length>0&&!!race.lines?.length&&race.lines.every(l=>l.length>0)&&flat.length===active.length&&new Set(flat).size===flat.length&&flat.every(c=>active.includes(c));}
export function withAxisContext(inputs:MarkInput[],race:Race):Race{
 const active=inputs.filter(x=>!x.entry.absent),profiles=new Map(active.map(x=>[x.entry.car,x.matched?priorProfile(x.history,race.date):{strength:null,leaderType:null,interval:null}])),valid=validContextLines({...race,entries:inputs.map(x=>x.entry)});
 const context:Record<number,AxisContext>={};
 for(const input of inputs){
  const car=input.entry.car,line=valid?race.lines!.find(l=>l.includes(car)):undefined,own=profiles.get(car),opponents=active.filter(x=>x.entry.car!==car).map(x=>profiles.get(x.entry.car)?.strength??null),strengths=line?.map(c=>profiles.get(c)?.strength??null);
  const average=opponents.length&&opponents.every(n=>n!==null)?opponents.reduce<number>((n,x)=>n+x!,0)/opponents.length:null;
  let power:string|null=null;
  if(line?.length===1)power='単騎';
  else if(strengths?.length&&strengths.every(n=>n!==null)&&own?.strength!==null&&own?.strength!==undefined){const max=Math.max(...strengths as number[]),min=Math.min(...strengths as number[]);power=max===min?'同評価':own.strength===max?'上位':own.strength===min?'下位':'中位';}
  context[car]={lineSize:line?`${line.length}人`:null,formation:valid?race.lines!.map(l=>l.length).sort((a,b)=>b-a).join('−'):null,divisions:valid?`${race.lines!.length}分戦`:null,field:active.length?`${active.length}車`:null,meetingDay:race.day>0?`${race.day}日目`:null,meetingGrade:race.grade||null,opponent:average===null?null:`${Math.floor(average/10)*10}〜${Math.floor(average/10)*10+10}%未満`,linePower:power,leaderType:line?profiles.get(line[0])?.leaderType??null:null,interval:own?.interval??null,session:race.session?SESSION_NAMES[race.session]:null,geometry:bankConditionAt(race.track,race.date).historical?race.track:null};
 }
 return {...race,axisContext:context};
}
export function historyAxisValue(row:History,id:ExtraAxisId):string|null{
 if(id==='lineSize')return row[14]?`${row[14]}人`:null;
 if(id==='meetingDay')return row[3]>0?`${row[3]}日目`:null;
 if(id==='meetingGrade')return row[4]||null;
 if(id==='field'){const peers=row[17];return peers&&new Set(peers.map(p=>p[0])).size===peers.length?`${peers.filter(p=>p[2]===1).length+(row[6]===1?1:0)}車`:null;}
 return row[18]?.[id]??null;
}
export function matchesAdditional(h:History,race:Race,tracks:string[],axis:ExtraAxisId,car:number){
 const target=race.axisContext?.[car]?.[axis];if(!target)return false;
 if(axis==='geometry'){
  const current=bankConditionAt(race.track,race.date).historical,past=bankConditionAt(tracks[h[1]],h[0]).historical;
  return !!current&&!!past&&bankLength(race.track,race.date)===bankLength(tracks[h[1]],h[0])&&Math.abs(current.straightM-past.straightM)<=5&&Math.abs(current.centerArcseconds-past.centerArcseconds)<=7200&&Math.abs(current.straightArcseconds-past.straightArcseconds)<=3600;
 }
 return historyAxisValue(h,axis)===target;
}
