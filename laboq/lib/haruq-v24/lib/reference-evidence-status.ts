import type {EvidenceAxis} from './composite-reference.ts';
import type {Entry} from './bank.ts';

// Descriptive facts only. Do not turn a small sample, axis agreement, or
// missing observation into a race probability or an arbitrary point score.
export function referenceEvidenceStatus(axes:EvidenceAxis[],entries:Entry[],lineReady:boolean){
 const active=new Set(entries.filter(e=>!e.absent).map(e=>e.car));
 return {lineReady,field:active.size,axes:axes.map(axis=>{
  const known=axis.rows.filter(r=>active.has(r.entry.car)&&r.available&&r.starts>0);
  const marked=known.filter(r=>r.mark!=='—'),samples=marked.map(r=>r.starts);
  return {id:axis.id,name:axis.name,known:known.length,missing:[...active].filter(car=>!known.some(r=>r.entry.car===car)),marked:marked.length,minimumStarts:samples.length?Math.min(...samples):null,maximumStarts:samples.length?Math.max(...samples):null};
 })};
}
