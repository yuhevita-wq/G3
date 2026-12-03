import {raceResult} from '@/lib/live';
export async function GET(request:Request){
 const id=new URL(request.url).searchParams.get('id')||'';
 if(!/^\d{16}$/.test(id))return Response.json({error:'16桁のレースIDを指定してください'},{status:400});
 try{return Response.json(await raceResult(id),{headers:{'Cache-Control':'no-store'}});}
 catch(error){return Response.json({error:error instanceof Error?error.message:'結果を取得できませんでした'},{status:502,headers:{'Cache-Control':'no-store'}});}
}
