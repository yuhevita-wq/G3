import {env} from 'cloudflare:workers';
import {BENTER_VERSION} from '@/lib/benter';
import source from '@/lib/haruq-offer-source.json';
export async function GET(){
 const headers={'Cache-Control':'no-store'};
 try{
  if(!env.DB||!env.ASSETS)throw Error();
  const response=await env.ASSETS.fetch(new Request('https://assets.local/research/benter/model.json'));
  if(!response.ok)throw Error();const policy=await response.json() as {version:string;sourceId:string};
  if(policy.version!==BENTER_VERSION||policy.sourceId!==source.sourceId)throw Error();
  await env.DB.batch([env.DB.prepare('SELECT id FROM v9_snapshots LIMIT 0'),env.DB.prepare('SELECT id FROM v9_outcomes LIMIT 0')]);
  return Response.json({version:BENTER_VERSION,sourceId:source.sourceId,ready:true,assets:true,database:true,validation:'benter_known_final_odds_research'},{headers});
 }catch{return Response.json({version:BENTER_VERSION,ready:false,error:'券種選択の資料・記録基盤を確認できません'},{status:503,headers});}
}
