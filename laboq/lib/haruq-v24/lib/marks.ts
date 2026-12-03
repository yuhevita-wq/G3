import {summarize,type Race,type History,type Entry,type Scope} from './bank.ts';
export const MARKS_VERSION='PLACE_PRIORITY_MARKS_V5';
export type MarkInput={entry:Entry;history:History[];matched:boolean};
const scopes={track:{track:true,type:false,day:false},day:{track:false,type:false,day:true},type:{track:false,type:true,day:false}};
export function riderMarks(inputs:MarkInput[],race:Race,tracks:string[],types:string[],start='2025-01-01',grade=false,scope?:Scope,sameClass=false){
 const rows=inputs.map(input=>{const stats=(s:Scope)=>summarize(input.history,race,s,tracks,types,start,grade,input.entry.car,sameClass?input.entry.class:undefined);const axes={track:stats(scopes.track),day:stats(scopes.day),type:stats(scopes.type)};
 const selected=scope?stats(scope):null;
 const complete=input.matched&&(selected?selected.starts>0:Object.values(axes).every(a=>a.starts>0));
 const score=complete&&!input.entry.absent?(selected?selected.top3:Object.values(axes).reduce((s,a)=>s+a.top3!,0)/3):null;
 const eligible=score!==null;
 const top2Rate=eligible?(selected?selected.top2:Object.values(axes).reduce((s,a)=>s+a.top2!,0)/3):null;
 const secondThirdRate=eligible?(selected?100*(selected.second+selected.third)/selected.starts:Object.values(axes).reduce((s,a)=>s+100*(a.second+a.third)/a.starts,0)/3):null;
 return {entry:input.entry,axes,length:stats({track:false,type:false,day:false,length:true}),role:stats({track:false,type:false,day:false,role:true}),selected,score:top2Rate,top2Rate,secondThirdRate,mark:'—',rank:null as number|null,status:input.entry.absent?'欠場':!input.matched?'未照合':!complete?'資料不足':'参考評価'};
 });
 type Row=typeof rows[number];
 const metrics=(r:Row,phase:'top2Rate'|'secondThirdRate')=>[r[phase]!,r.selected?.starts??Object.values(r.axes).reduce((n,a)=>n+a.starts,0),r.top2Rate!,r.selected?.win??Object.values(r.axes).reduce((n,a)=>n+a.win!,0)/3];
 const compare=(a:Row,b:Row,phase:'top2Rate'|'secondThirdRate')=>{const av=metrics(a,phase),bv=metrics(b,phase);for(let i=0;i<av.length;i++){const d=bv[i]-av[i];if(d)return d;}return 0;};
 const reserved=new Set<Row>();
 for(const phase of ['top2Rate','secondThirdRate'] as const){
  const scored=rows.filter(r=>r.score!==null&&!reserved.has(r)).sort((a,b)=>compare(a,b,phase));
  const symbols=phase==='top2Rate'?['◎','○']:['▲','△'];
  for(let i=0;i<Math.min(2,scored.length);i++){
   const row=scored[i];reserved.add(row);
   const tied=scored.filter(other=>compare(row,other,phase)===0);
   if(tied.length>1){for(const other of tied){other.status='同評価・順位保留';reserved.add(other);}continue;}
   row.rank=(phase==='top2Rate'?0:2)+i+1;row.mark=symbols[i];
  }
 }
 return rows;
}
