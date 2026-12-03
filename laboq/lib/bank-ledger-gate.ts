import registryData from '../public/data/bank-watch/eligibility.json' with {type:'json'};
import {validDate,type Entry,type Race} from './bank.ts';
import type {EvidenceAxis} from './composite-reference.ts';

export const BANK_LEDGER_GATE_VERSION='SAME_RIDER_BANK_PRIOR_LEDGER_V1';
export type BankLedgerContext=Pick<Race,'id'|'date'|'track'>;
export type BankLedgerRegistry={version:string;sourceSha256:string;tracks:Record<string,Record<string,{firstDate:string}>>};
export type BankLedgerRow={key:string;car:number;name:string;rawMark:string;starts:number;registered:boolean;firstObserved:string|null;used:boolean;reason:string};
export type BankLedgerStatus={version:string;track:string;date:string;rows:BankLedgerRow[]};
export const defaultBankLedgerRegistry:BankLedgerRegistry=registryData;

export function bankLedgerEligibility(entry:Entry,race:BankLedgerContext,registry:BankLedgerRegistry=defaultBankLedgerRegistry){
 const identity=entry.key===`${entry.name}|${entry.pref}|${entry.term}`;
 const record=identity?registry.tracks[race.track]?.[entry.key]:undefined;
 const registered=registry.version==='BANK_LEDGER_ELIGIBILITY_V1'&&validDate(race.date)&&!!record&&validDate(record.firstDate)&&record.firstDate<race.date;
 // A future registration must be indistinguishable from no prior registration.
 return {registered,firstObserved:registered?record!.firstDate:null};
}

export function gateBankEvidence(axes:EvidenceAxis[],entries:Entry[],race:BankLedgerContext,registry:BankLedgerRegistry=defaultBankLedgerRegistry){
 const track=axes.find(a=>a.id==='track');
 const rows:BankLedgerRow[]=entries.map(entry=>{
  const raw=track?.rows.find(r=>r.entry.car===entry.car&&r.entry.key===entry.key),eligibility=bankLedgerEligibility(entry,race,registry);
  const available=!!raw?.available&&(raw?.starts??0)>0&&!entry.absent&&!raw?.entry.absent,rawMark=raw?.mark??'—';
  const used=eligibility.registered&&available&&rawMark!=='—';
  return {key:entry.key,car:entry.car,name:entry.name,rawMark,starts:raw?.starts??0,...eligibility,used,reason:entry.absent?'欠場':!eligibility.registered?'同じ選手×バンクの過去台帳記録なし':!available?'今回の同バンク資料は未評価':rawMark==='—'?'今回の同バンク印なし':'過去台帳記録があるため採用'};
 });
 const eligible=new Set(rows.filter(r=>r.registered).map(r=>r.key));
 const gated=axes.map(a=>a.id!=='track'?a:{...a,rows:a.rows.map(r=>eligible.has(r.entry.key)?{...r}:{...r,mark:'—',available:false})});
 return {axes:gated,status:{version:BANK_LEDGER_GATE_VERSION,track:race.track,date:race.date,rows} satisfies BankLedgerStatus};
}

export function bankLedgerSummary(status:BankLedgerStatus,enabled=true){
 return status.rows.filter(r=>r.rawMark!=='—').map(r=>`${r.car}番${r.rawMark}:${enabled&&r.used?'採用':'未使用'}（${enabled?r.reason:'評価項目の選択で未使用'}）`).join(' / ');
}
