import type {Entry} from './bank.ts';
import type {Ticket} from './reference-tickets.ts';
import type {combinedOdds} from './combined-odds.ts';

// Arithmetic of the displayed equal-stake ticket set; not a hit/return forecast.
export function assessPurchase(entries:Entry[],tickets:Ticket[],combined:ReturnType<typeof combinedOdds>,pending=false){
 const active=entries.filter(e=>!e.absent),cars=new Set(active.map(e=>e.car));
 if(active.length<3||active.length>9||cars.size!==active.length||active.some(e=>!Number.isInteger(e.car)||e.car<1||e.car>9))return null;
 const ready=!pending&&combined.status==='ready'&&combined.unitValid&&combined.equal!==null&&tickets.length>0&&tickets.every(t=>t.every(car=>cars.has(car)));
 const equal=ready?combined.equal:null;
 const status=!equal?'pending':equal.minNet>0?'all-positive':equal.maxNet<=0?'nonpositive':'mixed';
 const condition=!equal?'収支条件の確認待ち':status==='all-positive'?`全${combined.count}組で的中時プラス`:status==='nonpositive'?'的中しても利益が出る組番なし':equal.minNet<0?'的中しても赤字になる組番あり':'的中して収支ゼロになる組番あり';
 return {status,condition,fieldSize:active.length,hitEvidence:'unverified',total:equal?.total??null,minNet:equal?.minNet??null,maxNet:equal?.maxNet??null} as const;
}
