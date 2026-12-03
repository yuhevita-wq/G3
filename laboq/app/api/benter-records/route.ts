import {env} from 'cloudflare:workers';
import {allRaceMarkets,allRaceResults,raceCard} from '@/lib/live';
import {buildHaruqTheory,HARUQ_THEORY_ORIGIN} from '@/lib/haruq-theory';
import sourceConfig from '@/lib/haruq-offer-source.json';
import {benterOffers,BENTER_VERSION,BENTER_MODES,type BenterMode,type BenterScope,type BenterModel} from '@/lib/benter';
import type {OfferObjective} from '@/lib/theoretical-offers';
const OFFER_OBJECTIVES=['profit','return','all'] as const;
import {settleVehicleTickets,unavailableSevenMarkets,type VehicleTicket} from '@/lib/seven-markets';
import {sha256,snapshotTiming} from '@/lib/v9-snapshot';
import type {History} from '@/lib/bank';
const response=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
function context(request:Request){const owner=request.headers.get('oai-authenticated-user-id');if(!owner)return {error:response({error:'保存・集計にはChatGPTでのサインインが必要です'},401)};if(!env.DB)return {error:response({error:'記録用データベースを確認できません'},503)};return {owner,db:env.DB};}
async function asset<T>(path:string):Promise<T>{if(!env.ASSETS)throw Error('成績原本を確認できません');const res=await env.ASSETS.fetch(new Request('https://assets.local'+path));if(!res.ok)throw Error('成績・券種選択資料を読み込めません');return res.json() as Promise<T>;}
export async function GET(request:Request){const c=context(request);if(c.error)return c.error;
 try{const url=new URL(request.url),objective=url.searchParams.get('objective')??'all';if(!OFFER_OBJECTIVES.includes(objective as OfferObjective))return response({error:'理論値の表示基準を確認してください'},400);const mode=url.searchParams.get('mode')??'joint',scope=url.searchParams.get('scope')??'haruq';if(!BENTER_MODES.includes(mode as BenterMode)||!['haruq','full'].includes(scope))return response({error:'比較モデルと評価範囲を確認してください'},400);const recordVersion=[BENTER_VERSION,mode,scope,objective].join(':'),raw=url.searchParams.get('cursor');let cursor:{at:string;id:string}|null=null;if(raw){try{cursor=JSON.parse(raw);if(!cursor||typeof cursor.at!=='string'||!Number.isFinite(Date.parse(cursor.at))||typeof cursor.id!=='string'||cursor.id.length>80)throw Error();}catch{return response({error:'読込位置を確認してください'},400);}}
  const query='SELECT s.id,s.race_id,s.race_date,s.track,s.version,s.created_at,s.timing,s.input_hash,s.payload,(s.id=(SELECT p.id FROM v9_snapshots p WHERE p.owner_id=s.owner_id AND p.race_id=s.race_id AND p.version=s.version AND p.timing=s.timing ORDER BY p.created_at ASC,p.id ASC LIMIT 1)) AS is_primary,(SELECT o.payload FROM v9_outcomes o WHERE o.snapshot_id=s.id AND o.owner_id=? ORDER BY o.created_at DESC,o.id DESC LIMIT 1) AS outcome_payload FROM v9_snapshots s WHERE s.owner_id=? AND s.version=?'+(cursor?' AND (s.created_at<? OR (s.created_at=? AND s.id<?))':'')+' ORDER BY s.created_at DESC,s.id DESC LIMIT 21',params=cursor?[c.owner,c.owner,recordVersion,cursor.at,cursor.at,cursor.id]:[c.owner,c.owner,recordVersion],result=await c.db!.prepare(query).bind(...params).all(),rows=result.results.slice(0,20),last=rows.at(-1);
  return response({nextCursor:result.results.length>20&&last?JSON.stringify({at:last.created_at,id:last.id}):null,records:rows.map(row=>{const {outcome_payload,...rest}=row;return {...rest,payload:JSON.parse(String(row.payload)),outcome:outcome_payload?JSON.parse(String(outcome_payload)):null};})});
 }catch{return response({error:'参考収支を読み込めません'},503);}
}
export async function POST(request:Request){const c=context(request);if(c.error)return c.error;if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return response({error:'送信元を確認できません'},403);
 try{const raw=await request.text();if(raw.length>2048)return response({error:'送信内容が大きすぎます'},413);const body=JSON.parse(raw) as {action:string;id:string;raceId?:string;version?:string;objective?:OfferObjective;mode?:BenterMode;scope?:BenterScope};
  if(body.action==='freeze'){
   const objective=body.objective??'all';if(!OFFER_OBJECTIVES.includes(objective))return response({error:'理論値の表示基準を確認してください'},400);const mode=body.mode??'joint',scope=body.scope??'haruq';if(!BENTER_MODES.includes(mode)||!['haruq','full'].includes(scope))return response({error:'比較モデルと評価範囲を確認してください'},400);const recordVersion=[BENTER_VERSION,mode,scope,objective].join(':');
   if(body.version!==BENTER_VERSION||!/^\d{16}$/.test(body.raceId??'')||!/^[-a-zA-Z0-9]{8,80}$/.test(body.id??''))return response({error:'予想版・レース・保存IDを確認してください'},400);
   const existing=await c.db!.prepare('SELECT owner_id,race_id,version,timing,payload FROM v9_snapshots WHERE id=?').bind(body.id).first();if(existing){if(existing.owner_id!==c.owner||existing.race_id!==body.raceId||existing.version!==recordVersion)return response({error:'保存IDが重複しています'},409);return response({id:body.id,timing:existing.timing,payload:JSON.parse(String(existing.payload)),alreadySaved:true});}
   const race=await raceCard(body.raceId!),catalog=await asset<{tracks:string[];types:string[];riders:{id:number;rider_key:string}[]}>('/data/catalog.json'),lookup=new Map(catalog.riders.map(r=>[r.rider_key,r.id]));
   const inputs=await Promise.all((race.entries??[]).map(async entry=>{const id=entry.id??lookup.get(entry.key);return {entry:{...entry,...(id===undefined?{}:{id})},matched:id!==undefined,history:id===undefined?[]:await asset<History[]>(`/data/riders/${id}.json`)};}));
   // Original forecast first. Current prices and results never enter the seed.
   const seed=buildHaruqTheory(inputs,race,catalog.tracks,catalog.types),book=await allRaceMarkets(race.id).catch(e=>unavailableSevenMarkets(race,inputs.map(i=>i.entry),e instanceof Error?e.message:'価格取得失敗'));
   const identity=(xs:typeof book.entries)=>xs.map(e=>`${e.car}:${e.name.replace(/\s/g,'')}:${!!e.absent}`).sort().join('|');if(identity(book.entries)!==identity(inputs.map(i=>i.entry)))throw Error('保存中に出走表が変化しました。更新してください');
   const model=await asset<BenterModel>('/research/benter/model.json').catch(()=>null);if(model&&(model.version!==BENTER_VERSION||model.sourceId!==sourceConfig.sourceId))throw Error('理論値モデルの版・土台が一致しません');
   const fullDecision=benterOffers({seed,entries:inputs.map(i=>i.entry),book,model,objective,mode,scope}),{distributions,...decision}=fullDecision,modelHash=await sha256(model),input={race,seed,theoryOrigin:HARUQ_THEORY_ORIGIN,axes:seed.axes,book,model,decision,modelHash},inputHash=await sha256(input),createdAt=new Date().toISOString(),timing=snapshotTiming(book,createdAt);
   await c.db!.prepare('INSERT INTO v9_snapshots (id,owner_id,race_id,race_date,track,version,created_at,timing,input_hash,payload) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(body.id,c.owner,race.id,race.date,race.track,recordVersion,createdAt,timing,inputHash,JSON.stringify(input)).run();return response({id:body.id,timing,createdAt,inputHash,payload:input});
  }
  if(body.action==='settle'){
   const record=await c.db!.prepare('SELECT race_id,payload FROM v9_snapshots WHERE id=? AND owner_id=? AND version GLOB ?').bind(body.id,c.owner,BENTER_VERSION+':*').first();if(!record)return response({error:'固定したこの方式の記録が見つかりません'},404);
   const input=JSON.parse(String(record.payload)) as {decision:{tickets:VehicleTicket[]}},result=await allRaceResults(String(record.race_id)),settlement=settleVehicleTickets(input.decision.tickets,result,String(record.race_id)),createdAt=new Date().toISOString(),resultHash=await sha256(result),payload={result,settlement};await c.db!.prepare('INSERT INTO v9_outcomes (id,snapshot_id,owner_id,created_at,result_hash,payload) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),body.id,c.owner,createdAt,resultHash,JSON.stringify(payload)).run();return response({id:body.id,...payload});
  }
  return response({error:'操作を確認してください'},400);
 }catch(e){return response({error:e instanceof Error?e.message:'保存・照合失敗'},502);}
}
