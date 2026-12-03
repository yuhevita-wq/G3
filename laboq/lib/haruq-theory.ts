import {unifiedReference} from './haruq-current/lib/independent-reference.ts';
import {REFERENCE_AXES,referenceEvidence} from './haruq-current/lib/composite-reference.ts';
import {summarize} from './haruq-current/lib/bank.ts';
import type {MarkInput} from './marks.ts';
import type {Race,History} from './bank.ts';
import type {HaruqSeed} from './haruq-seed.ts';
export const HARUQ_THEORY_ORIGIN={siteVersion:75,commit:'b8f0380e63184ffb7db81fe748aa6d51d6f07022',sourceId:'haruq-current75',historyStart:'2025-01-01'} as const;
// The only prediction entry point used by the normal page and vehicle API.
// No Laboq discovery axes, integrated marks, or stored research bets enter it.
export function buildHaruqTheory(inputs:MarkInput[],race:Race,tracks:string[],types:string[]):HaruqSeed{
 const reference=unifiedReference(inputs as unknown as Parameters<typeof unifiedReference>[0],race as unknown as Parameters<typeof unifiedReference>[1],tracks,types,HARUQ_THEORY_ORIGIN.historyStart,'none','all');
 return {sourceId:HARUQ_THEORY_ORIGIN.sourceId,sourceLabel:'ハルキュー現行75版・標準理論',sourceCommit:HARUQ_THEORY_ORIGIN.commit,version:reference.version,axes:reference.axes,tickets:reference.tickets,patterns:reference.reference.patterns.filter(p=>reference.scenarios.primaryIds.includes(p.id)),lineReady:reference.reference.lineReady,definition:reference.definition};
}
export function haruqMarks(inputs:MarkInput[],race:Race,tracks:string[],types:string[]){
 return referenceEvidence(inputs as unknown as Parameters<typeof referenceEvidence>[0],race as unknown as Parameters<typeof referenceEvidence>[1],tracks,types,HARUQ_THEORY_ORIGIN.historyStart,false,false);
}
export function haruqStatistics(history:History[],race:Race,tracks:string[],types:string[],axisId:string,car:number){
 const axis=REFERENCE_AXES.find(a=>a.id===axisId);if(!axis)throw Error('ハルキューの集計項目を確認してください');
 return summarize(history as unknown as Parameters<typeof summarize>[0],race as unknown as Parameters<typeof summarize>[1],axis.scope,tracks,types,HARUQ_THEORY_ORIGIN.historyStart,false,car);
}
