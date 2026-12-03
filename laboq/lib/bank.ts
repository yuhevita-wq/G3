import {matchesAdditional,type AxisContext,type Session} from './axis-context.ts';
import type {ExtraAxisId} from './axis-catalog.ts';
import {isNineRiderHistory,isNineRiderRace} from './nine-rider-history.ts';
import {bankLength,roleOfCar,type LineRole} from './rider-context.ts';
import {raceTypeKey,verifiedRaceClass,matchesHistoryClass,type RaceClass} from './race-type.ts';
export type RiderTactics={starts:number;back:number;finishes:[number,number,number,number]};
export type Entry={car:number;name:string;key:string;pref:string;term:number;class:string;score?:number;tactics?:RiderTactics;id?:number;absent?:boolean};
export type Race={id:string;date:string;track:string;type:string;day:number;grade:string;no:number;entries?:Entry[];source:string;session?:Session;axisContext?:Record<number,AxisContext>;url?:string;lines?:number[][]|null;market?:import('./race-details').Market};
export type History=[string,number,number,number,string,string,number,number,number,number|null,(RaceClass|null)?,string?,(LineRole|null)?,(number|null)?,(number|null)?,(number|null)?,(number[]|null)?,([number,number|null,number][])? , AxisContext?];
export type Scope={track:boolean;type:boolean;day:boolean;length?:boolean;role?:boolean;extra?:ExtraAxisId};
export function summarize(rows:History[],race:Race,scope:Scope,tracks:string[],types:string[],start='2025-01-01',grade=false,entryCar?:number,targetClass?:string){
 const targetType=scope.type?raceTypeKey(race.type,verifiedRaceClass(race.entries)):null;
 const targetLength=scope.length?bankLength(race.track,race.date):null;const targetRole=scope.role?roleOfCar(race.lines,entryCar??0):null;
 const nine=isNineRiderRace(race);
 const selected=rows.filter(r=>(!nine||isNineRiderHistory(r))&&r[0]>=start&&r[0]<race.date&&(!scope.track||tracks[r[1]]===race.track)&&(!scope.type||(targetType!==null&&raceTypeKey(types[r[2]],r[10]??null)===targetType))&&(!scope.day||r[3]===race.day)&&(!scope.length||(targetLength!==null&&bankLength(tracks[r[1]],r[0])===targetLength))&&(!scope.role||(targetRole!==null&&r[12]===targetRole))&&(!grade||(!!race.grade&&r[4]===race.grade))&&(!scope.extra||matchesAdditional(r,race,tracks,scope.extra,entryCar??0))&&matchesHistoryClass(r[5],targetClass));
 const a={entries:selected.length,starts:0,first:0,second:0,third:0,absent:0,unknown:0,win:null as number|null,top2:null as number|null,top3:null as number|null};
 for(const r of selected){a.starts+=r[6];a.absent+=r[7];a.unknown+=r[8];if(r[6]){if(r[9]===1)a.first++;if(r[9]===2)a.second++;if(r[9]===3)a.third++;}}
 if(a.starts){a.win=100*a.first/a.starts;a.top2=100*(a.first+a.second)/a.starts;a.top3=100*(a.first+a.second+a.third)/a.starts;}
 return a;
}
export function clean(s:string){return s.replace(/<[^>]*>/g,' ').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&#x([a-f\d]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/\s+/g,' ').normalize('NFKC').trim();}
export function validDate(date:string){return /^20\d{2}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(Date.parse(date))&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date;}
export function dateFromId(id:string){if(!/^\d{16}$/.test(id))throw Error('レースIDが不正です');const n=Number(id.slice(10,12));if(n<1||n>7)throw Error('開催日目が不正です');const d=new Date(`${id.slice(2,6)}-${id.slice(6,8)}-${id.slice(8,10)}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+n-1);return d.toISOString().slice(0,10);}
export function parseDaily(html:string,date:string):Race[]{
 if(/緊急メンテナンス中|<title>\s*DERUCA\s*<\/title>/i.test(html)){
  throw Error('楽天Kドリームスがメンテナンス中です。再開後に開催レースを再取得してください。');
 }
 const found=new Map<string,Race>();const grades=new Map<string,string>();for(const m of html.matchAll(/href="#k(\d+)"[^>]*>([\s\S]*?)<\/a>/gi)){const g=clean(m[2]).match(/(?:GP|G[1-3]|F[12])/)?.[0];if(g)grades.set(m[1],g);}
 const sections=html.split(/<div[^>]*class="kaisai-list"[^>]*>/i).slice(1);
 for(const section of sections){
  const header=section.split('</h3>')[0];
  const session:Session=/icon_status\s+morning/.test(header)?'morning':/icon_status\s+s3/.test(header)?'midnight':/icon_status\s+s2/.test(header)?'night':'day';
  const track=clean(section.match(/<span[^>]*class="velodrome"[^>]*>([\s\S]*?)<\/span>/i)?.[1]||'');

  for(const table of section.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)){
   const rows=[...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];let labels:string[]=[];
   for(const row of rows){
    if(/class="name[\s"]/i.test(row[1])){labels=[];for(const cell of row[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)){const n=Number(cell[1].match(/colspan="(\d+)"/)?.[1]||1);for(let i=0;i<n;i++)labels.push(clean(cell[2]));}continue;}
    if(!labels.length)continue;
    const cells=[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    cells.forEach((cell,index)=>{const match=cell[1].match(/href="(https:\/\/keirin\.kdreams\.jp\/[a-z]+\/racedetail\/(\d{16})\/)[^"]*"/);if(!match)return;const id=match[2];if(dateFromId(id)!==date)return;const type=labels[index]||'';if(!track||!type||/ガールズ|女子|L級/.test(type))return;found.set(id,{id,date,track,type,day:Number(id.slice(10,12)),grade:grades.get(id.slice(0,2))||'',no:Number(id.slice(-2)),source:'live',session,url:match[1]});});
   }
  }
 }
 return [...found.values()].sort((a,b)=>a.track.localeCompare(b.track,'ja')||a.no-b.no);
}
export function parseEntries(html:string,id:string):Entry[]{
 for(const table of html.matchAll(/<table\b[^>]*class="racecard_table"[^>]*>([\s\S]*?)<\/table>/gi)){
  if(!/競走得点/.test(table[1]))continue;
  const hasTacticsHeader=[...table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].some(row=>{
   const columns=[...row[1].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(cell=>clean(cell[1]).replace(/\s/g,''));
   return columns.slice(0,11).join(',')==='競走得点,S,B,逃,捲,差,マ,1着,2着,3着,着外';
  });
  const entries:Entry[]=[];
  for(const row of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
   const cells=[...row[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
   const num=cells.find(c=>/class="num(?:\s|")/.test(c[1]));const ix=cells.findIndex(c=>/class="rider(?:\s|")/.test(c[1]));if(!num||ix<0)continue;
   const rider=cells[ix][2];const profile=clean(rider.match(/<span[^>]*class="home"[^>]*>([\s\S]*?)<\/span>/)?.[1]||'');
   const parts=profile.split('/');const name=clean(rider.replace(/<span[^>]*class="home"[^>]*>[\s\S]*?<\/span>/,'' )).replace(/\s/g,'');
   const pref=(parts[0]||'').replace(/\s/g,'');const term=Number(parts[2]?.match(/^\d+/)?.[0]);const car=Number(clean(num[2]).match(/[1-9]/)?.[0]);
   if(!name||!pref||!term||!car)throw Error('選手情報の照合に必要な項目を取得できませんでした');
   const cls=clean(cells[ix+1]?.[2]||'');if(cls.startsWith('L'))throw Error('ガールズは集計対象外です');
   const rawScore=clean(cells[ix+4]?.[2]||'');
   const score=/^\d+\.\d{2}$/.test(rawScore)?Number(rawScore):undefined;
   let tactics:RiderTactics|undefined;
   if(hasTacticsHeader){
    const counts=cells.slice(ix+6,ix+15).map(cell=>clean(cell[2]));
    if(counts.length===9&&counts.every(value=>/^\d+$/.test(value))){
     const [back,escape,sprint,pass,follow,first,second,third,other]=counts.map(Number);
     const starts=first+second+third+other;
     if(starts>0&&back<=starts&&escape+sprint+pass+follow<=starts){
      tactics={starts,back,finishes:[escape,sprint,pass,follow]};
     }
    }
   }
   entries.push({car,name,...(tactics?{tactics}:{}),...(score===undefined?{}:{score}),key:`${name}|${pref}|${term}`,pref,term,class:cls,absent:/欠車|欠場/.test(profile+clean(row[1]))});
  }
  if(entries.length>=5&&entries.length<=9&&new Set(entries.map(e=>e.car)).size===entries.length)return entries;
 }
 throw Error('公開出走表を読み取れませんでした。公開前または取得先の形式変更の可能性があります。');
}
