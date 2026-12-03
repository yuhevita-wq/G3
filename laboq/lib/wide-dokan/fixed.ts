import type {Entry,Race} from '../bank.ts';

export const FIXED_SEED=1000;
export const FIXED_LEGS=2;
export type FixedRace=Pick<Race,'id'|'date'|'track'|'no'|'grade'|'type'>;
export type FixedCard={race:FixedRace;start:string;entries:Entry[];lines:number[][]|null;deadline:string|null};

export function fixedWidePair(card:FixedCard){
 const {race,entries,lines}=card;
 if(race.grade!=='F1'||!race.type.normalize('NFKC').startsWith('S級')||entries.length!==7||entries.some(e=>e.absent))return null;
 const ordered=[...entries].sort((a,b)=>a.car-b.car);
 if(ordered.some((e,i)=>e.car!==i+1||!Number.isFinite(e.score))||!lines||
   lines.flat().sort((a,b)=>a-b).join(',')!=='1,2,3,4,5,6,7')return null;
 const score=(car:number)=>Math.round(ordered[car-1].score!*100);
 const top=[...ordered].sort((a,b)=>score(b.car)-score(a.car)||a.car-b.car).slice(0,2);
 if(!lines.some(line=>top.every(e=>line.includes(e.car))))return null;
 const compareCars=(a:number[],b:number[])=>{
  for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]!==b[i])return a[i]-b[i];
  return a.length-b.length;
 };
 const ranked=lines.filter(line=>line.length>=2).sort((a,b)=>score(b[0])+score(b[1])-score(a[0])-score(a[1])||compareCars(a,b));
 if(ranked.length<2)return null;
 return [ranked[0][0],ranked[1][0]].sort((a,b)=>a-b).join('-');
}

export type FixedDay={raceId:null;failed:number;checked:number}|{
 raceId:string;failed:number;checked:number;track:string;no:number;pair:string;deadline:string|null;
 result:import('../seven-markets.ts').SevenResult|null;
};
