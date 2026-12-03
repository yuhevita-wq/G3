import {raceCard} from '@/lib/live';
export async function GET(request:Request){try{const id=new URL(request.url).searchParams.get('id')||'';return Response.json(await raceCard(id),{headers:{'Cache-Control':'no-store'}});}catch(error){return Response.json({error:error instanceof Error?error.message:'出走表を取得できませんでした'},{status:502});}}
