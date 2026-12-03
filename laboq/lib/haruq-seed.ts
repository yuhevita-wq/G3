import {unifiedReference} from './haruq-v24/lib/independent-reference.ts';
import type {MarkInput} from './marks.ts';
import type {Race} from './bank.ts';
import type {EvidenceAxis} from './independent-reference.ts';
import type {Ticket,ReferencePattern} from './reference-tickets.ts';
export const HARUQ_SOURCE_COMMIT='130a6bc92a602e75b8c220d3eba3d86b5df1061d';
export const HARUQ_HISTORY_START='2025-01-01';
// Unmodified frozen HaruQ V2.4, including its dedicated nine-rider branch.
// Later history tuple fields are ignored by this source; none are rewritten.
export type HaruqSeed={sourceId:string;sourceLabel:string;sourceCommit:string;version:string;axes:EvidenceAxis[];tickets:Ticket[];patterns:ReferencePattern[];lineReady:boolean;definition:string};
export function haruqSeed(inputs:MarkInput[],race:Race,tracks:string[],types:string[]):HaruqSeed{
 const source=unifiedReference(inputs as unknown as Parameters<typeof unifiedReference>[0],race as unknown as Parameters<typeof unifiedReference>[1],tracks,types,HARUQ_HISTORY_START,'none','all');
 return {sourceId:'haruq-v24',sourceLabel:'保存済みハルQ標準 V2.4',sourceCommit:HARUQ_SOURCE_COMMIT,version:source.version,axes:source.axes,tickets:source.tickets,patterns:source.reference.patterns.filter(p=>source.scenarios.primaryIds.includes(p.id)),lineReady:source.reference.lineReady,definition:source.definition};
}
