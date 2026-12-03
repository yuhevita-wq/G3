import type {Race} from '../bank.ts';
import type {Quote,VehicleTicket} from '../seven-markets.ts';

// Keep this order in sync with the exported model coefficients.
export function vetoFeatures(race:Race,tickets:readonly VehicleTicket[],quotes:readonly (Quote|undefined)[]){
 const cars=race.entries?.filter(entry=>!entry.absent).map(entry=>entry.car)??[];
 if(cars.length<5||cars.length>9||!tickets.length||tickets.length!==quotes.length||
  quotes.some(quote=>!quote||!Number.isFinite(quote.low)||quote.low<1))return null;
 const groups=new Map((race.lines??[]).flatMap((line,index)=>line.map(car=>[car,index] as const)));
 const lined=groups.size===cars.length&&cars.every(car=>groups.has(car));
 const sameLine=tickets.filter(ticket=>{
  const [a,b]=ticket.key.split('-').map(Number);
  return lined&&groups.get(a)===groups.get(b);
 }).length/tickets.length;
 const prices=quotes.map(quote=>quote!.low).sort((a,b)=>a-b);
 const minimum=Math.log(prices[0]);
 const maximum=Math.log(prices[prices.length-1]);
 const inverse=prices.reduce((sum,price)=>sum+1/price,0);
 const synthetic=-Math.log(inverse);
 const hasFavorite=prices.filter(price=>price<10).length/prices.length;
 return [synthetic,minimum,maximum,synthetic**2,minimum**2,maximum-minimum,hasFavorite,
  tickets.length,cars.length,Number(race.grade==='F1'),Number(race.grade==='F2'),
  Number(race.grade==='G3'),Number(lined),sameLine,lined?new Set(groups.values()).size:0,
  race.day/4,race.no/12];
}
