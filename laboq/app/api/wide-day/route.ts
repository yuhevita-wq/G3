import {validDate} from '@/lib/bank';
import {wideVenueDay} from '@/lib/live';

export async function GET(request:Request){
 const query=new URL(request.url).searchParams;
 const date=query.get('date')??'',track=query.get('track')??'';
 if(!validDate(date)||!track||track.length>30)return Response.json({error:'日付が不正です'},{status:400});
 try{return Response.json(await wideVenueDay(date,track),{headers:{'Cache-Control':'private, max-age=45'}});}
 catch(error){return Response.json({error:error instanceof Error?error.message:'開催情報を取得できませんでした'},{status:502});}
}
