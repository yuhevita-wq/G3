import {riderMarks,type MarkInput} from './marks.ts';
import {referenceEvidence,compositeReference} from './independent-reference.ts';
import {mergeReference} from './reference-tickets.ts';
import {resultFilterLabel,type ResultFilters} from './result-filters.ts';
import type {Race,Scope} from './bank.ts';
export function compareResultFilters(inputs:MarkInput[],race:Race,tracks:string[],types:string[],start:string,scope:Scope,before:ResultFilters,after:ResultFilters){
 const build=(f:ResultFilters)=>{
  const marks=riderMarks(inputs,race,tracks,types,start,f.grade,scope,f.sameClass);
  const axes=referenceEvidence(inputs,race,tracks,types,start,f.grade,f.sameClass);
  return {marks,axes,reference:compositeReference(axes,inputs.map(x=>x.entry),race.lines??null)};
 };
 const prior=build(before),current=build(after);
 const rows=current.marks.map(now=>{const old=prior.marks.find(m=>m.entry.car===now.entry.car)!;return {entry:now.entry,beforeStarts:old.selected?.starts??0,afterStarts:now.selected?.starts??0,beforeMark:old.mark,afterMark:now.mark,beforeRole:prior.reference.summaries.find(s=>s.entry.car===now.entry.car)?.selection??'欠場',afterRole:current.reference.summaries.find(s=>s.entry.car===now.entry.car)?.selection??'欠場'};});
 const changedCenters=inputs.filter(x=>prior.reference.heads.includes(x.entry.car)!==current.reference.heads.includes(x.entry.car)).map(x=>{
  const changes=current.axes.map(axis=>{const a=prior.axes.find(p=>p.id===axis.id)?.rows.find(r=>r.entry.car===x.entry.car),b=axis.rows.find(r=>r.entry.car===x.entry.car)!;
   return a&&(a.mark!==b.mark||a.starts!==b.starts)?`${axis.name} ${a.mark}→${b.mark}（${a.starts}→${b.starts}走）`:null;
  }).filter((s):s is string=>s!==null);
  return {car:x.entry.car,name:x.entry.name,entered:current.reference.heads.includes(x.entry.car),reason:changes.length?changes.join(' ／ '):'本人の印は同じですが、他候補の印の組み合わせが変わりました。'};
 });
 return {beforeLabel:resultFilterLabel(before,race),afterLabel:resultFilterLabel(after,race),rows,changedCenters,beforeHeads:prior.reference.heads,afterHeads:current.reference.heads,beforeCanCompose:prior.reference.canCompose,afterCanCompose:current.reference.canCompose,beforePoints:mergeReference(prior.reference.patterns).length,afterPoints:mergeReference(current.reference.patterns).length};
}
