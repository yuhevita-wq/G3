import {parseRaceResult} from './race-result';
import {parseRaceOdds} from './race-odds';
import {parseLines} from './race-details';
import {parseDaily,parseEntries,validDate,dateFromId,type Race} from './bank';
const dailyCache=new Map<string,{at:number;rows:Race[]}>();
async function html(url:string){const res=await fetch(url,{cache:'no-store',headers:{'User-Agent':'Mozilla/5.0 (compatible; HaruqRiderBank/1.0)','Accept-Language':'ja'},signal:AbortSignal.timeout(25000)});if(!res.ok)throw Error(`出走表の取得先からエラーが返りました (${res.status})`);const text=await res.text();if(text.length>2_000_000)throw Error('出走表のサイズが上限を超えました');return text;}
export async function daily(date:string){
 if(!validDate(date))throw Error('日付が不正です');
 const cached=dailyCache.get(date);if(cached&&Date.now()-cached.at<120000)return cached.rows;
 const rows=parseDaily(await html(`https://keirin.kdreams.jp/kaisai/${date.replaceAll('-','/')}/`),date);
 if(dailyCache.size>8)dailyCache.clear();dailyCache.set(date,{at:Date.now(),rows});return rows;
}
export async function raceCard(id:string){
 if(!/^\d{16}$/.test(id))throw Error('16桁のレースIDを指定してください');
 const date=dateFromId(id);const rows=await daily(date);const r=rows.find(x=>x.id===id);
 if(!r?.url)throw Error('指定レースが公開出走表に見つかりませんでした');
 const text=await html(r.url);const title=cleanTitle(text);
 if(!title.includes(r.track)||!title.includes(`${r.no}R`))throw Error('出走表と指定レースの一致を確認できませんでした');
 const entries=parseEntries(text,id);return {...r,entries,lines:parseLines(text,entries)};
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
