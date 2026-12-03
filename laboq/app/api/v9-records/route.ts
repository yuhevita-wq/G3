import {env} from 'cloudflare:workers';
import {allRaceMarkets,allRaceResults,raceCard} from '@/lib/live';
import {v9Decision,v9Evidence,V9_VERSION,type AbilityEstimate} from '@/lib/v9-signals';
import {researchPortfolio} from '@/lib/v9-portfolio';
import {sha256,snapshotTiming} from '@/lib/v9-snapshot';
import {settleVehicleTickets,unavailableSevenMarkets,type VehicleTicket} from '@/lib/seven-markets';
import type {History} from '@/lib/bank';
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
function context(request:Request){const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return {error:response({error:'保存・集計にはChatGPTでのサインインが必要です'},401)};if(!env.DB)return {error:response({error:'予想記録用データベースが利用できません'},503)};return {owner,db:env.DB};}
async function asset<T>(path:string):Promise<T>{if(!env.ASSETS)throw Error('成績原本へのアクセスを確認できません');const res=await env.ASSETS.fetch(new Request('https://assets.local'+path));if(!res.ok)throw Error('成績原本を読み込めませんでした');return res.json() as Promise<T>;}
export async function GET(request:Request){const c=context(request);if(c.error)return c.error;
 try{const rawCursor=new URL(request.url).searchParams.get('cursor');let cursor:{at:string;id:string}|null=null;if(rawCursor){try{cursor=JSON.parse(rawCursor);if(!cursor||typeof cursor.at!=='string'||!Number.isFinite(Date.parse(cursor.at))||typeof cursor.id!=='string'||cursor.id.length>80)throw Error();}catch{return response({error:'読込位置を確認してください'},400);}}
  const condition=cursor?' AND (s.created_at<? OR (s.created_at=? AND s.id<?))':'',query='SELECT s.id,s.race_id,s.race_date,s.track,s.version,s.created_at,s.timing,s.input_hash,s.payload,(s.id=(SELECT p.id FROM v9_snapshots p WHERE p.owner_id=s.owner_id AND p.race_id=s.race_id AND p.version=s.version AND p.timing=s.timing ORDER BY p.created_at ASC,p.id ASC LIMIT 1)) AS is_primary,(SELECT o.payload FROM v9_outcomes o WHERE o.snapshot_id=s.id AND o.owner_id=? ORDER BY o.created_at DESC,o.id DESC LIMIT 1) AS outcome_payload FROM v9_snapshots s WHERE s.owner_id=?'+condition+' ORDER BY s.created_at DESC,s.id DESC LIMIT 101';
  const params=cursor?[c.owner,c.owner,cursor.at,cursor.at,cursor.id]:[c.owner,c.owner],result=await c.db!.prepare(query).bind(...params).all(),more=result.results.length>100,records=result.results.slice(0,100),last=records.at(-1);
  return response({limit:100,nextCursor:more&&last?JSON.stringify({at:last.created_at,id:last.id}):null,records:records.map(row=>{const {outcome_payload,...rest}=row;return {...rest,payload:JSON.parse(String(row.payload)),outcome:outcome_payload?JSON.parse(String(outcome_payload)):null};})});
 }catch{return response({error:'予想記録を読み込めませんでした'},503);}
}
export async function POST(request:Request){const c=context(request);if(c.error)return c.error;
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return response({error:'送信元を確認できません'},403);
 if(Number(request.headers.get('content-length')??0)>2048)return response({error:'リクエストが大きすぎます'},413);
 try{const raw=await request.text();if(raw.length>2048)return response({error:'リクエストが大きすぎます'},413);const body=JSON.parse(raw) as {action?:string;raceId?:string;id?:string;version?:string};
  if(body.action==='freeze'){
   if(body.version!==V9_VERSION||!/^\d{16}$/.test(body.raceId??'')||!/^[-a-zA-Z0-9]{8,80}$/.test(body.id??''))return response({error:'予想方式・レースID・保存IDを確認してください'},400);
   const existing=await c.db!.prepare('SELECT owner_id,race_id,version,timing,created_at,input_hash,payload FROM v9_snapshots WHERE id=?').bind(body.id).first();if(existing){if(existing.owner_id!==c.owner||existing.race_id!==body.raceId||existing.version!==V9_VERSION)return response({error:'保存IDが重複しています'},409);return response({id:body.id,alreadySaved:true,timing:existing.timing,createdAt:existing.created_at,inputHash:existing.input_hash,payload:JSON.parse(String(existing.payload))});}
   // Server regenerates from the unchanged rider archive, then captures prices.
   // No result API or result fields are consulted before this immutable insert.
   const race=await raceCard(body.raceId!),catalog=await asset<{tracks:string[];types:string[];riders:{id:number;rider_key:string}[]}>('/data/catalog.json'),lookup=new Map(catalog.riders.map(r=>[r.rider_key,r.id]));
   const inputs=await Promise.all((race.entries??[]).map(async entry=>{const id=entry.id??lookup.get(entry.key);return {entry:{...entry,...(id===undefined?{}:{id})},matched:id!==undefined,history:id===undefined?[]:await asset<History[]>(`/data/riders/${id}.json`)};}));
   const axes=v9Evidence(inputs,race,catalog.tracks,catalog.types),book=await allRaceMarkets(race.id).catch(error=>unavailableSevenMarkets(race,inputs.map(i=>i.entry),error instanceof Error?error.message:'オッズの取得に失敗しました'));
   const identity=(es:typeof book.entries)=>es.map(e=>[e.car,e.name.replace(/\s/g,''),!!e.absent].join(':')).sort().join('|');
   if(identity(inputs.map(i=>i.entry))!==identity(book.entries))throw Error('保存中に出走表が変化しました。出走表を更新してください');
   const [model,summary]=await Promise.all([asset<Record<string,AbilityEstimate>>('/research/v9/model.json'),asset<{version:string;selected:{mask:number;strategy:string}}>('/research/v9/summary.json')]);
   if(summary.version!==V9_VERSION)throw Error('研究モデルの版が一致しません');
   const paper=researchPortfolio(axes,inputs.map(i=>i.entry),race.lines??null,book,model,summary.selected.mask,summary.selected.strategy),modelHash=await sha256(model);
   const decision=v9Decision(axes,book),createdAt=new Date().toISOString(),timing=snapshotTiming(book,createdAt),input={race,axes,book,decision,paper,modelHash},inputHash=await sha256(input);
   await c.db!.prepare('INSERT INTO v9_snapshots (id,owner_id,race_id,race_date,track,version,created_at,timing,input_hash,payload) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(body.id,c.owner,race.id,race.date,race.track,V9_VERSION,createdAt,timing,inputHash,JSON.stringify(input)).run();
   return response({id:body.id,raceId:race.id,createdAt,timing,inputHash,payload:input});
  }
  if(body.action==='settle'){
   if(!body.id)return response({error:'固定した予想を指定してください'},400);
   const record=await c.db!.prepare('SELECT race_id,payload FROM v9_snapshots WHERE id=? AND owner_id=?').bind(body.id,c.owner).first();if(!record)return response({error:'固定した予想が見つかりません'},404);
   const input=JSON.parse(String(record.payload)) as {decision:{tickets:VehicleTicket[]};paper?:{tickets:VehicleTicket[]}},result=await allRaceResults(String(record.race_id)),settlement=settleVehicleTickets(input.decision.tickets,result,String(record.race_id)),paperSettlement=input.paper?settleVehicleTickets(input.paper.tickets,result,String(record.race_id)):null,createdAt=new Date().toISOString(),resultHash=await sha256(result),payload={result,settlement,paperSettlement};
   await c.db!.prepare('INSERT INTO v9_outcomes (id,snapshot_id,owner_id,created_at,result_hash,payload) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),body.id,c.owner,createdAt,resultHash,JSON.stringify(payload)).run();return response({id:body.id,createdAt,...payload});
  }
  return response({error:'操作を確認してください'},400);
 }catch(error){return response({error:error instanceof Error?error.message:'予想記録を保存できませんでした'},502);}
}
