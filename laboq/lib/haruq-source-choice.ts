import {haruqSeed,type HaruqSeed} from './haruq-seed.ts';
import {generateResearchReference,type ResearchConfigId,researchConfig} from './laboq-research.ts';
import {generateResearchView,type ResearchViewId,researchView} from './laboq-research-views.ts';
import type {MarkInput} from './marks.ts';import type {Race} from './bank.ts';
export const HARUQ_FORECAST_SOURCES=['haruq-v24','original:length-interval','original:length-field-day','original:divisions','expanded:length-interval','expanded:length-field-day','expanded:divisions','expanded:all'] as const;
export type HaruqForecastSource=typeof HARUQ_FORECAST_SOURCES[number];
export function haruqSourceChoice(inputs:MarkInput[],race:Race,tracks:string[],types:string[],sourceId:HaruqForecastSource):HaruqSeed{
 if(sourceId==='haruq-v24')return haruqSeed(inputs,race,tracks,types);
 if(!HARUQ_FORECAST_SOURCES.includes(sourceId))throw Error('保存済み予想ソースを確認してください');
 if(sourceId.startsWith('original:')){const id=sourceId.slice(9) as ResearchConfigId,out=generateResearchReference(inputs,race,tracks,types,id);return {sourceId,sourceLabel:'発掘'+researchConfig(id).number+'原型／'+researchConfig(id).label,sourceCommit:'801a548122063fbb4154f01d0abddda82d938173',version:out.version,axes:out.axes,tickets:out.tickets,patterns:out.reference.patterns.filter(p=>out.scenarios.primaryIds.includes(p.id)),lineReady:out.reference.lineReady,definition:out.definition};}
 const id=sourceId.slice(9) as ResearchViewId,out=generateResearchView(inputs,race,tracks,types,id);return {sourceId,sourceLabel:'V8 '+researchView(id).number+'／'+researchView(id).label,sourceCommit:'801a548122063fbb4154f01d0abddda82d938173',version:out.version,axes:out.axes,tickets:out.tickets,patterns:out.reference.patterns,lineReady:out.reference.evidenceStatus.lineReady,definition:'保存済みV8の買い目をそのまま使用。'};
}
