import {daily} from '@/lib/live';
export async function GET(request:Request){try{const date=new URL(request.url).searchParams.get('date')||'';return Response.json({races:await daily(date)},{headers:{'Cache-Control':'private, max-age=60'}});}catch(error){return Response.json({error:error instanceof Error?error.message:'出走表を取得できませんでした'},{status:502});}}
