import type {VenueRace} from './wide-dokan/streak';
import {parseRaceResult} from './race-result';
import {parseRaceOdds} from './race-odds';
import {parseLines} from './race-details';
import {parseSevenMarkets,parseSevenResult} from './seven-markets';
import {parseDaily,parseEntries,validDate,dateFromId,type Race} from './bank';
const dailyCache=new Map<string,{at:number;rows:Race[]}>();
async function html(url:string){const res=await fetch(url,{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0 (compatible; HaruqRiderBank/1.0)','Accept-Language':'ja'},signal:AbortSignal.timeout(25000)});if(!res.ok)throw Error(`出走表の取得先からエラーが返りました (${res.status})`);const text=await res.text();if(text.length>2_000_000)throw Error('出走表のサイズが上限を超えました');return text;}
export async function daily(date:string){
 if(!validDate(date))throw Error('日付が不正です');
 const cached=dailyCache.get(date);if(cached&&Date.now()-cached.at<120000)return cached.rows;
 const rows=parseDaily(await html(`https://keirin.kdreams.jp/kaisai/${date.replaceAll('-','/')}/`),date);
 if(dailyCache.size>8)dailyCache.clear();dailyCache.set(date,{at:Date.now(),rows});return rows;
}
export async function raceCardSource(id:string){
 if(!/^\d{16}$/.test(id))throw Error('16桁のレースIDを指定してください');
 const date=dateFromId(id);const rows=await daily(date);const r=rows.find(x=>x.id===id);
 if(!r?.url)throw Error('指定レースが公開出走表に見つかりませんでした');
 const text=await html(r.url),fetchedAt=new Date().toISOString(),title=cleanTitle(text);
 if(!title.includes(r.track)||!title.includes(`${r.no}R`))throw Error('出走表と指定レースの一致を確認できませんでした');
 const entries=parseEntries(text,id);
 return {card:{...r,entries,lines:parseLines(text,entries)},text,fetchedAt};
}
export async function raceCard(id:string){
 return (await raceCardSource(id)).card;
}
function cleanTitle(text:string){return text.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.normalize('NFKC')||'';}

export async function raceOdds(id:string){
 if(!/^\d{16}$/.test(id))throw Error('16桁のレースIDを指定してください');
 const rows=await daily(dateFromId(id)),race=rows.find(r=>r.id===id);
 if(!race?.url)throw Error('指定レースが公開オッズに見つかりませんでした');
 const url=new URL(race.url);url.searchParams.set('pageType','odds');url.searchParams.set('kakeshikiType','3rentan');
 const text=await html(url.toString());
 return parseRaceOdds(text,race,parseEntries(text,id),url.toString());
}

export async function raceResult(id:string){
 if(!/^\d{16}$/.test(id))throw Error('16桁のレースIDを指定してください');
 const rows=await daily(dateFromId(id));const r=rows.find(x=>x.id===id);
 if(!r?.url)throw Error('指定レースが公開結果に見つかりませんでした');
 const text=await html(r.url);const title=cleanTitle(text);
 if(!title.includes(r.track)||!title.includes(`${r.no}R`))throw Error('結果と指定レースの一致を確認できませんでした');
 return parseRaceResult(text,id,parseEntries(text,id),r.url);
}

// V9 endpoints are separate: V8 odds, results and settlement stay unchanged.
export async function allRaceMarkets(id:string){
 if(!/^\d{16}$/.test(id))throw Error('16桁のレースIDを指定してください');
 const race=(await daily(dateFromId(id))).find(r=>r.id===id);
 if(!race?.url)throw Error('指定レースが公開オッズに見つかりませんでした');
 const url=new URL(race.url);url.searchParams.set('pageType','odds');url.searchParams.set('kakeshikiType','3rentan');
 const text=await html(url.toString());return parseSevenMarkets(text,race,parseEntries(text,id),url.toString());
}
export async function allRaceResults(id:string){
 if(!/^\d{16}$/.test(id))throw Error('16桁のレースIDを指定してください');
 const race=(await daily(dateFromId(id))).find(r=>r.id===id);
 if(!race?.url)throw Error('指定レースが公開結果に見つかりませんでした');
 const text=await html(race.url),title=cleanTitle(text);
 if(!title.includes(race.track)||!title.includes(`${race.no}R`))throw Error('結果と指定レースの一致を確認できませんでした');
 return parseSevenResult(text,id,parseEntries(text,id),race.url);
}

export async function wideVenueDay(date:string,track:string){
 const races=(await daily(date)).filter(r=>r.track===track);
 const rows:VenueRace[]=[];
 for(let offset=0;offset<races.length;offset+=6){
  const batch=await Promise.all(races.slice(offset,offset+6).map(async race=>{
   try{
    if(!race.url)throw Error('出走表URLがありません');
    const oddsUrl=new URL(race.url);
    oddsUrl.searchParams.set('pageType','odds');
    oddsUrl.searchParams.set('kakeshikiType','wide');
    const [text,oddsHtml]=await Promise.all([html(race.url),html(oddsUrl.href).catch(()=>null)]);
    const title=cleanTitle(text);
    if(!title.includes(race.track)||!title.includes(`${race.no}R`))throw Error('指定レースとの一致を確認できません');
    const entries=parseEntries(text,race.id);
    const time=text.match(/<dt class="bet">投票締切<\/dt>\s*<dd>(\d{2}:\d{2})<\/dd>/)?.[1];
    let result=null;
    try{result=parseSevenResult(text,race.id,entries,race.url);}catch{}
    let markets=null;
    try{
     if(oddsHtml)markets=parseSevenMarkets(oddsHtml,race,parseEntries(oddsHtml,race.id),oddsUrl.href).markets;
    }catch{}
    return {race:{...race,entries,lines:parseLines(text,entries)},deadline:time?`${date}T${time}:00+09:00`:null,result,odds:markets?.wide??null,markets};
   }catch{return {race,deadline:null,result:null};}
  }));
  rows.push(...batch);
 }
 return {rows};
}
