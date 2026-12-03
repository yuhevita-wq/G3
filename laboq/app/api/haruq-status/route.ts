import {env} from 'cloudflare:workers';
import {RELAXATION_VERSION} from '@/lib/haruq-relaxation';
import source from '@/lib/haruq-selected-source.json';
export async function GET(){
 const headers={'Cache-Control':'no-store'};
 try{
  if(!env.DB||!env.ASSETS)throw Error();
  const response=await env.ASSETS.fetch(new Request('https://assets.local/research/difficulty/policy.json'));
  if(!response.ok)throw Error();const policy=await response.json() as {version:string;sourceId:string};
  if(policy.version!==RELAXATION_VERSION||policy.sourceId!==source.sourceId)throw Error();
  await env.DB.batch([env.DB.prepare('SELECT id FROM v9_snapshots LIMIT 0'),env.DB.prepare('SELECT id FROM v9_outcomes LIMIT 0')]);
  return Response.json({version:RELAXATION_VERSION,sourceId:source.sourceId,ready:true,assets:true,database:true,validation:'known_final_odds_research'},{headers});
 }catch{return Response.json({version:RELAXATION_VERSION,ready:false,error:'券種選択の資料・記録基盤を確認できません'},{status:503,headers});}
}
