import {abilityCandidates,V9_VERSION,type AbilityEstimate} from './v9-signals.ts';
import {BET_KINDS,type SevenMarkets,type VehicleTicket} from './seven-markets.ts';
import type {EvidenceAxis} from './independent-reference.ts';
import type {Entry} from './bank.ts';
// Application port of the fixed V2 study's portfolio stage. Verified against
// the study's race-by-race ledger; this output is paper research, not adoption.
export function researchPortfolio(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null,book:SevenMarkets,model:Record<string,AbilityEstimate>,mask:number,strategy:string){
 if(!Number.isInteger(mask)||mask<1||mask>31||!['A','C','D',...BET_KINDS.map(k=>'B:'+k)].includes(strategy))throw Error('研究構成を確認してください');
 const candidates=abilityCandidates(axes,entries,lines,book.frameByCar,mask),unique=new Map<string,{kind:typeof BET_KINDS[number];key:string;expected:number;low:number;high:number;feature:string;signals:string[]}>();
 for(const c of candidates){const e=model[c.feature],q=c.kind&&c.key?book.markets[c.kind]?.quotes[c.key]:null;if(!c.kind||!c.key||!e||!q||e.n<200||e.hits<10||e.calibrationN<50)continue;
  const expected=Math.min(e.lower,e.calibratedLower)*q.low;if(!(expected>1.1))continue;const id=`${c.kind}:${c.key}`,old=unique.get(id);if(!old||expected>old.expected)unique.set(id,{kind:c.kind,key:c.key,expected,low:q.low,high:q.high,feature:c.feature,signals:c.signals.map(s=>s.label)});
 }
 const all=[...unique.values()].sort((a,b)=>a.kind.localeCompare(b.kind)||a.key.localeCompare(b.key)),groups=Object.fromEntries(BET_KINDS.map(k=>[k,all.filter(c=>c.kind===k)])) as Record<typeof BET_KINDS[number],typeof all>;
 const best=BET_KINDS.map(k=>({k,margin:groups[k].reduce((s,c)=>s+c.expected-1,0)})).sort((a,b)=>b.margin-a.margin||BET_KINDS.indexOf(a.k)-BET_KINDS.indexOf(b.k))[0].k;
 const rows=strategy==='D'?all:strategy==='C'?groups[best]:groups[strategy==='A'?'trifecta':strategy.slice(2) as typeof BET_KINDS[number]],tickets:VehicleTicket[]=rows.map(r=>({kind:r.kind,key:r.key,unit:100,signals:r.signals}));
 return {version:V9_VERSION,mask,strategy,validation:'unvalidated_paper' as const,points:tickets.length,stake:tickets.length*100,tickets,rows};
}
