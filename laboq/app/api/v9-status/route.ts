import {env} from 'cloudflare:workers';
import {V9_VERSION} from '@/lib/v9-signals';
// Read-only deployment check: no owner identity or prediction rows are exposed.
export async function GET(){
 const headers={'Cache-Control':'no-store'};
 if(!env.DB||!env.ASSETS)return Response.json({version:V9_VERSION,ready:false,assets:!!env.ASSETS,database:!!env.DB},{status:503,headers});
 try{
  const [catalogResponse,summaryResponse]=await Promise.all([env.ASSETS.fetch(new Request('https://assets.local/data/catalog.json')),env.ASSETS.fetch(new Request('https://assets.local/research/v9/summary.json'))]);
  if(!catalogResponse.ok||!summaryResponse.ok)throw Error();
  const catalog=await catalogResponse.json() as {riders?:unknown[]},summary=await summaryResponse.json() as {version?:string};
  if(!Array.isArray(catalog.riders)||summary.version!==V9_VERSION)throw Error();
  await env.DB.batch([env.DB.prepare('SELECT id FROM v9_snapshots LIMIT 0'),env.DB.prepare('SELECT id FROM v9_outcomes LIMIT 0')]);
  return Response.json({version:V9_VERSION,ready:true,assets:true,database:true,decision:'skip',paper:'unvalidated'},{headers});
 }catch{return Response.json({version:V9_VERSION,ready:false,error:'記録用データ基盤の確認に失敗しました'},{status:503,headers});}
}
