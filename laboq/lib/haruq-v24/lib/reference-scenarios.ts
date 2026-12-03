import {mergeReference,type ReferencePattern} from './reference-tickets.ts';

export const REFERENCE_SCENARIOS_VERSION='PRIMARY_WITH_OPTIONAL_SCENARIOS_V1';
export function referenceScenarios(patterns:ReferencePattern[]){
 const primary=patterns.filter(p=>p.category==='中心案'||p.category==='中心');
 const additional=patterns.filter(p=>!primary.includes(p));
 const primaryTickets=mergeReference(primary),allTickets=mergeReference(patterns);
 return {version:REFERENCE_SCENARIOS_VERSION,primaryIds:primary.map(p=>p.id),additionalIds:additional.map(p=>p.id),primaryTickets,allTickets,additionalPoints:allTickets.length-primaryTickets.length};
}

export function selectReferenceScenarios(patterns:ReferencePattern[],additionalIds:string[]){
 const groups=referenceScenarios(patterns),selected=new Set([...groups.primaryIds,...additionalIds.filter(id=>groups.additionalIds.includes(id))]);
 const included=patterns.filter(p=>selected.has(p.id));
 return {patterns:included,tickets:mergeReference(included)};
}
