import {expandReference,mergeReference,type ReferencePattern} from './reference-tickets.ts';

// Keep each ordered 1-2 prefix exactly as generated. Only inherit a third
// from a full-evidence formation that already supported that exact prefix.
export function restorePairThirds(current:ReferencePattern[],evidence:ReferencePattern[]):ReferencePattern[]{
 const existing=mergeReference(current),covered=new Set(existing.map(t=>t.join('-')));
 const prefixes=new Set(existing.map(t=>`${t[0]}-${t[1]}`));
 const additions=new Map<string,{first:number;second:number;third:number[];reasons:Set<string>}>();
 for(const p of evidence)for(const [first,second,third] of p.tickets){
  const prefix=`${first}-${second}`;
  if(!prefixes.has(prefix)||covered.has(`${prefix}-${third}`))continue;
  let group=additions.get(prefix);
  if(!group){group={first,second,third:[],reasons:new Set()};additions.set(prefix,group);}
  if(!group.third.includes(third))group.third.push(third);
  group.reasons.add(p.reason);
 }
 for(const group of additions.values())group.third.sort((a,b)=>a-b);
 const patterns:ReferencePattern[]=[],done=new Set<string>();
 for(const [prefix,group] of additions){
  if(done.has(prefix))continue;
  const reverse=`${group.second}-${group.first}`,other=additions.get(reverse);
  const folded=!!other&&group.third.join(',')===other.third.join(',');
  const pair=[group.first,group.second].sort((a,b)=>a-b);
  const fields:[number[],number[],number[]]=folded?[pair,pair,group.third]:[[group.first],[group.second],group.third];
  done.add(prefix);if(folded)done.add(reverse);
  const reasons=[...new Set([...group.reasons,...(folded?other!.reasons:[])])];
  const tickets=expandReference(fields);
  patterns.push({id:`third-restore-${folded?pair.join('-'):prefix}`,category:'3着の補完',title:folded?`${pair.join('・')}番の折り返し：3着を補完`:`${group.first}→${group.second}：3着を補完`,fields,tickets,points:tickets.length,reason:`1・2着は既存案と同じ組です。採用項目の印の質とラインでこの組に対して支持された3着候補だけを補完します。根拠：${reasons.join(' ／ ')}`});
 }
 return patterns;
}
