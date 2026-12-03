import type {Entry} from './bank.ts';
export type ReferenceMark={entry:Pick<Entry,'car'|'absent'>;mark:string};
export type Ticket=[number,number,number];
export type ReferencePattern={id:string;category:string;title:string;reason:string;fields:[number[],number[],number[]];tickets:Ticket[];points:number};
const unique=(xs:number[])=>[...new Set(xs)].sort((a,b)=>a-b);
export function expandReference(fields:[number[],number[],number[]]):Ticket[]{
 const found=new Map<string,Ticket>();for(const a of fields[0])for(const b of fields[1])for(const c of fields[2])if(new Set([a,b,c]).size===3)found.set(`${a}-${b}-${c}`,[a,b,c]);
 return [...found.values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);
}
export function mergeReference(patterns:Pick<ReferencePattern,'tickets'>[]):Ticket[]{
 const found=new Map<string,Ticket>();for(const p of patterns)for(const t of p.tickets)found.set(t.join('-'),t);return [...found.values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]);
}
export type ReferenceContext={symbol:string;car:number;line:number[];role:string;partner:number|null;partnerRole:string|null};
const role=(position:number,length:number)=>length===1?'単騎':position===0?'先頭':position===1?'番手':`${position+1}番手`;
export function referenceTickets(marks:ReferenceMark[],lines:number[][]|null){
 const active=new Set(marks.filter(r=>!r.entry.absent).map(r=>r.entry.car));
 const pick=(symbols:string[])=>unique(marks.filter(r=>active.has(r.entry.car)&&symbols.includes(r.mark)).map(r=>r.entry.car));
 const upper=pick(['◎','○']),lower=pick(['▲','△']),marked=unique([...upper,...lower]);
 const flat=lines?.flat()??[];
 const valid=!!lines?.length&&lines.every(l=>l.length>0)&&flat.length===active.size&&new Set(flat).size===flat.length&&flat.every(car=>active.has(car));
 const patterns:ReferencePattern[]=[],contexts:ReferenceContext[]=[],notices:string[]=[];
 const covered=new Set<string>();
 const add=(id:string,category:string,title:string,reason:string,fields:[number[],number[],number[]])=>{
  const clean=fields.map(f=>unique(f.filter(car=>active.has(car)))) as [number[],number[],number[]];const tickets=expandReference(clean);
  // A covered formation adds no new scenario. Keep only formations with new combinations.
  if(!tickets.length||tickets.every(t=>covered.has(t.join('-'))))return;
  patterns.push({id,category,title,reason,fields:clean,tickets,points:tickets.length});
  for(const t of tickets)covered.add(t.join('-'));
 };
 const lineFor=(car:number)=>valid?lines!.find(l=>l.includes(car)):undefined;
 const sameLine=upper.length===2&&!!lineFor(upper[0])?.includes(upper[1]);
 const centerDescription=valid?(sameLine?'◎・○が同じライン。2人が一緒に残る形。':'◎・○が別ライン。2人が上位を分ける形。'):'ライン未確認のため、印だけの暫定案。';
 if(upper.length===2){
  add('center-top2','中心',sameLine?'◎・○の同ライン決着':valid?'◎・○の異線決着':'◎・○の上位決着',`${centerDescription}1・2着を両方向にし、3着候補は▲・△。`,[upper,upper,lower]);
  add('center-split','中心','▲・△が2着に入る形',`${centerDescription}◎・○を1着と3着、▲・△を2着に置く別の形。`,[upper,lower,upper]);
 }else notices.push('◎・○が揃っていないため、2人を組にする中心案は保留します。');
 if(!valid)return {patterns,lineReady:false,marked,contexts,notices};
 const label=(car:number)=>`${marks.find(m=>m.entry.car===car)?.mark!=='—'?marks.find(m=>m.entry.car===car)?.mark:'無印'}${car}`;
 for(const symbol of ['◎','○']){
  const anchors=marks.filter(m=>m.mark===symbol&&active.has(m.entry.car));if(anchors.length!==1)continue;
  const car=anchors[0].entry.car,line=lineFor(car)!;const position=line.indexOf(car);
  // One adjacent teammate only: a leader's follower, or the rider immediately in front.
  const partnerPosition=position===0?1:position-1;
  const partner=line[partnerPosition]??null;
  contexts.push({symbol,car,line,role:role(position,line.length),partner,partnerRole:partner===null?null:role(partnerPosition,line.length)});
  if(partner===null){notices.push(`${symbol}${car}は単騎のため、同ラインの相手を追加しません。`);continue;}
  const outside=marked.filter(x=>!line.includes(x));
  const relation=`${label(car)}は${role(position,line.length)}、${label(partner)}は同ラインの${role(partnerPosition,line.length)}。`;
  if(symbol==='◎'){
   add('primary-line-pair','◎のライン連動',`${car}―${partner}が1・2着`,`${relation}◎を1着、直前・直後の連係相手を2着、別線の印を3着に置く。`,[[car],[partner],outside]);
   add('primary-line-split','◎のライン連動',`${car}―${partner}が1・3着`,`${relation}別線の印が2着に入る形も分けて補完する。`,[[car],outside,[partner]]);
   add('primary-line-reverse-pair','別展開の補完',`${partner}が逆転、${car}が2着`,`${relation}連係相手が◎より先着する別展開。中心案とは分けて比較する。`,[[partner],[car],outside]);
   add('primary-line-reverse-split','別展開の補完',`${partner}が逆転、${car}が3着`,`${relation}連係相手が先着し、別線の印が2着に入る別展開。`,[[partner],outside,[car]]);
  }else{
   const pair=unique([car,partner]);
   // The third rider is supported only in third place when its front pair occupies 1-2.
   const tail=position<=1&&partnerPosition<=1?line.slice(2):[];
   const third=unique([...outside,...tail]);
   add('secondary-line-pair','○のライン連動',`${pair.join('・')}のライン筋と逆順`,`${relation}この2人だけを1・2着の両方向にする。3着は別線の印${tail.length?`と同ラインの${tail.map(x=>label(x)).join('・')}（3番手以降）`:''}。他の無印を1・2着には広げない。`,[pair,pair,third]);
  }
 }
 return {patterns,lineReady:true,marked,contexts,notices};
}
