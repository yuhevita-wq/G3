import type {Entry} from './bank.ts';
import type {Ticket} from './reference-tickets.ts';
import type {combinedOdds} from './combined-odds.ts';

const RANGES:Readonly<Partial<Record<number,ReadonlyArray<{minimum:number;maximum:number}>>>>=Object.freeze({7:[{minimum:3.5,maximum:4},{minimum:8,maximum:20}],9:[{minimum:25,maximum:150}]});
// Retained as historical context only. Never determines purchase recommendation.
export function referenceOddsBand(entries:Entry[],tickets:Ticket[],combined:ReturnType<typeof combinedOdds>,pending=false){
 const active=entries.filter(e=>!e.absent),cars=new Set(active.map(e=>e.car)),fieldSize=active.length,ranges=RANGES[fieldSize];
 if(!ranges||cars.size!==fieldSize||active.some(e=>!Number.isInteger(e.car)||e.car<1||e.car>9))return null;
 const ready=!pending&&combined.status==='ready'&&combined.synthetic!==null&&Number.isFinite(combined.synthetic)&&tickets.length>0&&tickets.every(t=>t.every(car=>cars.has(car)));
 const position=!ready?'pending':ranges.some(r=>combined.synthetic!>=r.minimum&&combined.synthetic!<r.maximum)?'inside':'outside';
 return {position,fieldSize,ranges,condition:`${fieldSize}車立て · 合成${ranges.map(r=>`${r.minimum}倍以上${r.maximum}倍未満`).join(' または ')}`} as const;
}

export const REFERENCE_EVIDENCE_MODEL='INDEPENDENT_REFERENCE_V2_3';
export const REFERENCE_EVIDENCE={
 7:{inside:{races:2059,hits:166,cost:1942100,returned:2132620},outside:{races:4299,hits:774,cost:4231200,returned:3096420}},
 9:{inside:{races:321,hits:9,cost:293300,returned:804730},outside:{races:621,hits:72,cost:740500,returned:390890}},
} as const;
