import {parseMarket,type Market} from './race-details.ts';
import {clean,type Entry,type Race} from './bank.ts';

export type RaceOdds=Market&{raceId:string;status:'available'|'partial'|'unavailable';confirmed:boolean;expected:number;entries:Entry[]};
export function parseRaceOdds(html:string,race:Race,entries:Entry[],source:string,fetchedAt=new Date().toISOString()):RaceOdds{
 const title=clean(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]??'');
 if(!title.includes(race.track)||!new RegExp(`(?:^|[^0-9])${race.no}R(?:[^0-9]|$)`).test(title))throw Error('オッズと指定レースの一致を確認できませんでした');
 const canonical=html.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i)?.[1];
 if(canonical&&!canonical.includes(`/racedetail/${race.id}/`))throw Error('オッズのレースIDが一致しません');
 const market=parseMarket(html,race.date,source,fetchedAt);
 const active=new Set(entries.filter(e=>!e.absent).map(e=>e.car));
 // Never attach another roster's prices, withdrawn riders, or malformed tuples.
 const odds=Object.fromEntries(Object.entries(market.odds).filter(([key,value])=>{
  const cars=key.split('-').map(Number);
  return cars.length===3&&new Set(cars).size===3&&cars.every(c=>active.has(c))&&Number.isFinite(value)&&value>=1;
 }));
 const count=Object.keys(odds).length,n=active.size,expected=n>=3?n*(n-1)*(n-2):0;
 const header=html.match(/<div class="odds_header\b[^>]*>([\s\S]*?)<\/h4>/)?.[1]??'';
 return {...market,odds,raceId:race.id,entries,status:!count?'unavailable':count===expected?'available':'partial',expected,confirmed:/class="icon_confirmed"[^>]*>\s*確定オッズ/.test(header)};
}
export function sameOddsRoster(market:RaceOdds|null,raceId:string,entries:Entry[]):market is RaceOdds{
 const cars=(xs:Entry[])=>xs.filter(e=>!e.absent).map(e=>e.car).sort((a,b)=>a-b).join(',');
 return !!market&&market.raceId===raceId&&cars(market.entries)===cars(entries);
}
export function shouldRefreshOdds(market:RaceOdds,date:string,now=Date.now()){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(now));
 return !market.confirmed&&date>=day&&(!market.deadline||now<Date.parse(market.deadline));
}
