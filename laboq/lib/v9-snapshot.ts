import type {SevenMarkets} from './seven-markets.ts';
export function snapshotTiming(book:SevenMarkets,createdAt:string){
 const now=Date.parse(createdAt),deadline=book.deadline?Date.parse(book.deadline):NaN,quotes=Object.values(book.markets).filter(m=>Object.keys(m.quotes).length);
 if(!Number.isFinite(deadline))return 'unverified' as const;
 if(now>=deadline||quotes.some(m=>m.phase==='final'))return 'research_after_deadline' as const;
 if(!quotes.length||quotes.some(m=>m.phase!=='pre_race'||!m.observedAt||Date.parse(m.observedAt)>now||now-Date.parse(m.observedAt)>300000||Date.parse(m.fetchedAt)>now||now-Date.parse(m.fetchedAt)>60000))return 'pre_off_unverified_prices' as const;
 return 'pre_off_verified' as const;
}
export const TIMING_LABELS={pre_off_verified:'発走前固定・価格時刻確認済',pre_off_unverified_prices:'発走前固定・価格時刻の確認不足',research_after_deadline:'締切後の研究記録',unverified:'時刻未確認の研究記録'};
export async function sha256(value:unknown){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(b=>b.toString(16).padStart(2,'0')).join('');}
