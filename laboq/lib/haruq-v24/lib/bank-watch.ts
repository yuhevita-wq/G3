import type {Entry,Race} from './bank.ts';
import type {EvidenceAxis} from './composite-reference.ts';

export const BANK_WATCH_VERSION='BANK_DISTINCT_WATCH_V1';
export const WATCH_AXES=['type','length','role'] as const;
export const WATCH_AXIS_NAMES={track:'同バンク',type:'同種別',length:'同周長',role:'同役割'};
export type WatchAxis=typeof WATCH_AXES[number];
export type WatchComparison='complete'|'partial'|'none';
export type WatchMeasure={mark:string;n:number;first:number;second:number;third:number};
export type BankWatchEvent={raceId:string;date:string;no:number;type:string;grade:string;day:number;car:number;riderClass:string;bank:WatchMeasure;others:Record<WatchAxis,WatchMeasure>;comparison:WatchComparison;line:number[]|null;linePosition:number|null;started:boolean;finish:number|null};
export type BankWatchProfile={key:string;name:string;pref:string;term:number;track:string;events:BankWatchEvent[]};
export type BankWatchShard={version:string;track:string;profiles:Record<string,BankWatchProfile>};
export type BankWatchIndex={version:string;release:string;created:string;periodStart:string;periodEnd:string;historyStart:string;condition:string;counts:{riders:number;profiles:number;events:number;complete:number;partial:number};tracks:Record<string,{file:string;profiles:number;events:number;sha256:string}>};

const upper=(s:string)=>s==='◎'||s==='○';
export const comparisonLabel=(c:WatchComparison)=>c==='complete'?'3項目で比較可能':c==='partial'?'一部未評価・比較に留意':'他項目は未評価・比較保留';
export const watchFinish=(e:Pick<BankWatchEvent,'started'|'finish'>)=>!e.started?'未出走':e.finish===null?'着順なし（出走）':`${e.finish}着`;

export function currentBankWatch(axes:EvidenceAxis[],entry:Entry){
 const measure=(id:string):WatchMeasure=>{const r=axes.find(a=>a.id===id)?.rows.find(r=>r.entry.car===entry.car&&r.entry.key===entry.key);return r&&r.available&&r.starts>0&&!r.entry.absent&&!entry.absent?{mark:r.mark,n:r.starts,first:r.first,second:r.second,third:r.third}:{mark:'—',n:0,first:0,second:0,third:0};};
 const bank=measure('track'),others=Object.fromEntries(WATCH_AXES.map(id=>[id,measure(id)])) as Record<WatchAxis,WatchMeasure>;
 const known=WATCH_AXES.filter(id=>others[id].n>0).length,comparison:WatchComparison=known===3?'complete':known?'partial':'none';
 return {bank,others,comparison,qualifies:!entry.absent&&bank.n>0&&upper(bank.mark)&&!WATCH_AXES.some(id=>upper(others[id].mark))};
}

export function validWatchShard(value:unknown,track:string):value is BankWatchShard{
 if(!value||typeof value!=='object')return false;
 const v=value as Partial<BankWatchShard>;return v.version===BANK_WATCH_VERSION&&v.track===track&&!!v.profiles&&typeof v.profiles==='object'&&!Array.isArray(v.profiles);
}

// Even the existence of a future-only profile must not label a past rider.
// The ledger is retrospective reference material; it never enters marks or tickets.
export function priorWatchEvents(profile:BankWatchProfile|undefined,entry:Entry,race:Pick<Race,'date'|'track'|'id'>){
 if(!profile||profile.key!==entry.key||profile.name!==entry.name||profile.pref!==entry.pref||profile.term!==entry.term||profile.track!==race.track)return [];
 return profile.events.filter(e=>e.date<race.date&&e.raceId!==race.id).sort((a,b)=>b.date.localeCompare(a.date)||b.no-a.no);
}

export function watchOutcomeCounts(events:BankWatchEvent[]){
 return events.reduce((a,e)=>{a.total++;if(!e.started)a.notStarted++;else{a.started++;if(e.finish===1)a.first++;else if(e.finish===2)a.second++;else if(e.finish===3)a.third++;else a.other++;}return a;},{total:0,started:0,notStarted:0,first:0,second:0,third:0,other:0});
}
