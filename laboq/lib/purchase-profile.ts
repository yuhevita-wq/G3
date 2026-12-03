import type {EvidenceAxis} from './composite-reference.ts';
import type {Entry} from './bank.ts';
export function purchaseProfile(axes:EvidenceAxis[],entries:Entry[],lines:number[][]|null,heads:number[]){
 const active=new Set(entries.filter(e=>!e.absent).map(e=>e.car));
 const rows=(a:EvidenceAxis)=>a.rows.filter(r=>active.has(r.entry.car)&&r.available&&r.starts>0);
 const validAxes=axes.filter(a=>rows(a).length>0);
 const nominations=validAxes.flatMap(a=>rows(a).filter(r=>r.mark==='◎').map(r=>r.entry.car));
 const distinct=new Set(nominations).size;
 const agreement=validAxes.length<4||nominations.length!==4?'資料欠け':distinct===1?'◎一致':distinct===2?'◎2人に分散':'◎3人以上に分散';
 const flat=lines?.flat()??[];
 const lineReady=!!lines?.length&&lines.every(l=>l.length>0)&&flat.length===active.size&&new Set(flat).size===active.size&&flat.every(c=>active.has(c));
 const relations=validAxes.flatMap(a=>{const us=rows(a).filter(r=>['◎','○'].includes(r.mark));return us.length===2?[!!lines?.some(l=>us.every(r=>l.includes(r.entry.car)))]:[];});
 const connection=!lineReady||relations.length!==4?'並び・印不足':relations.every(Boolean)?'同ラインのみ':relations.every(x=>!x)?'別ラインのみ':'同・別ライン混在';
 const supports=heads.map(c=>validAxes.filter(a=>rows(a).some(r=>r.entry.car===c&&['◎','○'].includes(r.mark))).length);
 const breadth=!supports.length?'上位候補なし':supports.every(n=>n>=2)?'全候補に複数項目支持':'単項目支持の候補あり';
 const starts=validAxes.flatMap(a=>rows(a).filter(r=>['◎','○'].includes(r.mark)).map(r=>r.starts));
 const minimum=starts.length?Math.min(...starts):null;
 const sample=minimum===null||validAxes.length<4?'資料欠け':minimum<10?'最少10走未満':minimum<30?'最少10〜29走':'最少30走以上';
 return {key:[agreement,connection,breadth,sample].join('|'),agreement,connection,breadth,sample,minimumStarts:minimum,axisCount:validAxes.length};
}
