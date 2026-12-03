import type {RiderTactics} from '../bank.ts';
import type {SevenMarket,SevenMarkets} from '../seven-markets.ts';
import type {Podium} from './portfolio.ts';

export const STREAK_SEED=1000;
export const METHODS={
 top1:'上位2人のワイド1点',
 top2:'首位から2・3位へ2点',
 top3:'上位3人のワイドBOX3点',
 axis3:'首位から2〜4位へ3点',
 mix2:'3位から1・2位へ2点',
} as const;
export type Method=keyof typeof METHODS;

function sameTactics(a:RiderTactics|undefined,b:RiderTactics|undefined){
 if(!a||!b||a.starts<=0||b.starts<=0)return false;
 if(a.back*b.starts!==b.back*a.starts)return false;
 const totalA=a.finishes.reduce((sum,count)=>sum+count,0);
 const totalB=b.finishes.reduce((sum,count)=>sum+count,0);
 return totalA>0&&totalB>0&&a.finishes.every((count,i)=>count*totalB===b.finishes[i]*totalA);
}

export function streakPairs(podiums:Podium[],method:Method,tactics?:ReadonlyMap<number,RiderTactics>,lines?:readonly (readonly number[])[]|null){
 const scores=new Map<number,number>();
 for(const podium of podiums)for(const car of podium.cars)scores.set(car,(scores.get(car)??0)+podium.probability);
 const ranked=[...scores].sort(([x,p],[y,q])=>q-p||x-y).map(([car])=>car);
 const [a,b,c,d]=ranked;
 if(d===undefined)return [];
 if(method==='mix2'&&tactics){
  const partners=ranked.filter(car=>car!==c&&!sameTactics(tactics.get(c),tactics.get(car))).slice(0,2);
  const [higher,lower]=partners;
  const lineup=lines?.flat()??[];
  const completeLineup=lineup.length===ranked.length&&new Set(lineup).size===ranked.length&&ranked.every(car=>lineup.includes(car));
  const addPair=lower!==undefined&&completeLineup&&lines?.some(line=>line.includes(higher)&&line.includes(lower));
  const selected=partners.map(car=>[c,car]);
  if(addPair)selected.push([higher,lower]);
  return selected.map(pair=>pair.sort((x,y)=>x-y).join('-')).sort();
 }
 const pairs={top1:[[a,b]],top2:[[a,b],[a,c]],top3:[[a,b],[a,c],[b,c]],axis3:[[a,b],[a,c],[a,d]],mix2:[[a,c],[b,c]]};
 return pairs[method].map(pair=>pair.sort((x,y)=>x-y).join('-')).sort();
}

export function allocateWide(pairs:string[],balance:number){
 const units=Math.floor(balance/100);
 if(!pairs.length||units<pairs.length)return [];
 return pairs.map((pair,i)=>({pair,stake:100*(Math.floor(units/pairs.length)+Number(i<units%pairs.length))}));
}

export type VenueRace={race:import('../bank.ts').Race;deadline:string|null;result:import('../seven-markets.ts').SevenResult|null;odds?:SevenMarket|null;markets?:SevenMarkets['markets']|null};
