import type {Entry,History,Race} from '../bank.ts';
import type {SevenMarkets} from '../seven-markets.ts';

type RiderRecord={entry:Entry;history:History[]};
export type Podium={cars:number[];probability:number};
export type WideTicket={pair:string;stake:number;probability:number;low:number;high:number};

export function podiumModel(race:Race|null,records:RiderRecord[]):Podium[] {
 if(!race)return [];
 const riders=records.filter(r=>!r.entry.absent).sort((a,b)=>a.entry.car-b.entry.car);
 if(riders.length<5||riders.length>9)return [];
 const start=new Date(Date.parse(race.date)-365*86400000).toISOString().slice(0,10);
 const prior=3/riders.length;
 const weights=riders.map(({entry,history})=>{
  const rows=history.filter(r=>r[0]>=start&&r[0]<race.date&&r[6]===1);
  const matches=rows.filter(r=>r[5]===entry.class);
  const selected=matches.length>=10?matches:rows;
  const hits=selected.filter(r=>r[9]!==null&&r[9]>=1&&r[9]<=3).length;
  const rate=(hits+20*prior)/(selected.length+20);
  return {car:entry.car,weight:rate/(1-rate),count:selected.length};
 });
 if(weights.some(r=>r.count===0))return [];
 const rows:Podium[]=[];
 for(let a=0;a<weights.length;a++)for(let b=a+1;b<weights.length;b++)for(let c=b+1;c<weights.length;c++){
  rows.push({cars:[weights[a].car,weights[b].car,weights[c].car],probability:weights[a].weight*weights[b].weight*weights[c].weight});
 }
 const sum=rows.reduce((total,row)=>total+row.probability,0);
 return rows.map(row=>({...row,probability:row.probability/sum}));
}

export function calibratedTopThreeRates(podiums:Podium[]){
 const baseline=new Map<number,number>();
 const calibrated=new Map<number,number>();
 let total=0;
 // The power of two minimized individual probability error on the October calibration set.
 for(const {cars,probability} of podiums){
  const weight=probability**2;
  total+=weight;
  for(const car of cars){
   baseline.set(car,(baseline.get(car)??0)+probability);
   calibrated.set(car,(calibrated.get(car)??0)+weight);
  }
 }
 if(total===0)return [];
 return [...baseline].sort(([a,p],[b,q])=>q-p||a-b)
  .map(([car])=>({car,probability:calibrated.get(car)!/total}));
}

export function widePortfolio(book:SevenMarkets|undefined,podiums:Podium[],budget:number,edge:number,minOdds:number){
 if(!book||!podiums.length||!Number.isSafeInteger(budget)||budget<100||budget%100||!Number.isFinite(edge)||edge<1||!Number.isFinite(minOdds)||minOdds<1)return null;
 const modelCars=[...new Set(podiums.flatMap(p=>p.cars))].sort((a,b)=>a-b).join(',');
 const marketCars=book.entries.filter(e=>!e.absent).map(e=>e.car).sort((a,b)=>a-b).join(',');
 if(modelCars!==marketCars||book.markets.wide.status!=='available')return null;
 const quotes=book.markets.wide.quotes;
 const candidates=Object.entries(quotes).flatMap(([pair,quote])=>{
  const cars=pair.split('-').map(Number);
  const wins=podiums.map(p=>cars.every(car=>p.cars.includes(car)));
  const probability=podiums.reduce((sum,p,i)=>sum+(wins[i]?p.probability:0),0);
  return quote.low>=minOdds&&probability*quote.low>=edge?[{pair,...quote,probability,wins}]:[];
 });
 const units=budget/100;
 type Plan={tickets:WideTicket[];grow:number;hit:number;expected:number};
 let best:Plan|null=null;
 function evaluate(indices:number[]){
  const size=indices.length;
  if(size>units)return;
  const tickets=indices.map((index,i)=>{
   const {pair,low,high,probability}=candidates[index];
   return {pair,low,high,probability,stake:100*(Math.floor(units/size)+Number(i<units%size))};
  });
  let grow=0,hit=0;
  const expected=tickets.reduce((sum,t)=>sum+t.stake*t.low*t.probability,0)/budget;
  for(let i=0;i<podiums.length;i++){
   const payout=tickets.reduce((sum,t,j)=>sum+(candidates[indices[j]].wins[i]?t.stake*t.low:0),0);
   if(payout>0)hit+=podiums[i].probability;
   if(payout>budget+1e-8)grow+=podiums[i].probability;
  }
  if(grow<=0)return;
  const sameGrowth=best&&Math.abs(grow-best.grow)<=1e-10;
  const betterTie=best&&(expected>best.expected+1e-10||Math.abs(expected-best.expected)<=1e-10&&tickets.length<best.tickets.length);
  if(!best||grow>best.grow+1e-10||sameGrowth&&betterTie){
   best={tickets,grow,hit,expected};
  }
 }
 candidates.sort((a,b)=>b.probability*b.low-a.probability*a.low||a.pair.localeCompare(b.pair));
 for(let a=0;a<candidates.length;a++){
  evaluate([a]);
  for(let b=a+1;b<candidates.length&&units>=2;b++){
   evaluate([a,b]);
   for(let c=b+1;c<candidates.length&&units>=3;c++)evaluate([a,b,c]);
  }
 }
 return {plan:best as Plan|null,eligible:candidates.length};
}
