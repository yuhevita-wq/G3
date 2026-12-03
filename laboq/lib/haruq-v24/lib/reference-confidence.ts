import type {EvidenceAxis} from './composite-reference.ts';
import type {ReferencePattern} from './reference-tickets.ts';
export const CONFIDENCE_VERSION='EVIDENCE_CONFIDENCE_V1';
export const AXIS_PRIORITY:Record<string,string>={type:'主軸',role:'主軸',length:'補助',track:'参考'};
const upper=(s:string)=>s==='◎'||s==='○',placed=(s:string)=>s==='▲'||s==='△';
export function markPriority(axes:EvidenceAxis[],car:number){
 const mark=(id:string)=>{const r=axes.find(a=>a.id===id)?.rows.find(r=>r.entry.car===car);return r?.available&&r.starts>0?r.mark:'—';};
 const t=mark('type'),r=mark('role'),l=mark('length'),b=mark('track');
 if(upper(t)&&upper(r))return {tier:1,label:'種別・役割の上位一致'};
 if(t==='◎'||r==='◎')return {tier:2,label:'種別・役割の◎'};
 if(t==='○'||r==='○')return {tier:3,label:'種別・役割の○'};
 if(placed(t)||placed(r))return {tier:4,label:'種別・役割の相手評価'};
 if(upper(l))return {tier:5,label:'周長の補助上位'};
 if(placed(l))return {tier:6,label:'周長の補助相手'};
 if(upper(b)||placed(b))return {tier:7,label:'同バンクだけの参考評価'};
 return {tier:8,label:'根拠不足'};
}
export function referenceConfidence(pattern:ReferencePattern,axes:EvidenceAxis[],activeCars:number[],lineReady:boolean,sourceIds:string[]){
 const source=axes.filter(a=>sourceIds.includes(a.id));
 const symbol=(a:EvidenceAxis|undefined,car:number)=>{const r=a?.rows.find(r=>r.entry.car===car);return r?.available&&r.starts>0?r.mark:'—';};
 const type=axes.find(a=>a.id==='type'),role=axes.find(a=>a.id==='role'),length=axes.find(a=>a.id==='length'),track=axes.find(a=>a.id==='track');
 const primary=[type,role].filter((a):a is EvidenceAxis=>!!a&&sourceIds.includes(a.id));
 const pairs=pattern.tickets.map(t=>[t[0],t[1]]);
 const agree=pairs.length>0&&pairs.every(p=>p.every(car=>upper(symbol(type,car))&&upper(symbol(role,car))));
 const shared=pairs.length>0&&pairs.every(p=>primary.some(a=>p.every(car=>upper(symbol(a,car)))));
 const cross=pairs.length>0&&pairs.every(p=>p.every(car=>primary.some(a=>upper(symbol(a,car)))));
 const supported=pairs.length>0&&pairs.every(p=>p.every(car=>primary.some(a=>symbol(a,car)!=='—')));
 const upperPoints=agree?40:shared?28:cross?22:supported?18:sourceIds.includes('length')&&pairs.every(p=>p.every(c=>upper(symbol(length,c))))?12:sourceIds.includes('track')?6:0;
 const thirdValues=pattern.tickets.map(t=>primary.some(a=>placed(symbol(a,t[2])))?20:primary.some(a=>upper(symbol(a,t[2])))?15:sourceIds.includes('length')&&symbol(length,t[2])!=='—'?10:sourceIds.includes('track')&&symbol(track,t[2])!=='—'?4:0);
 const thirdPoints=thirdValues.length?Math.min(...thirdValues):0;
 const used=[...new Set(pattern.tickets.flat())];
 const samples=used.flatMap(car=>source.flatMap(a=>{const r=a.rows.find(r=>r.entry.car===car);return r?.available&&r.starts>0&&r.mark!=='—'?[r.starts]:[];}));
 const missing=used.some(car=>!source.some(a=>symbol(a,car)!=='—'));
 const minimumSample=missing||!samples.length?0:Math.min(...samples);
 const samplePoints=Math.round(25*minimumSample/(minimumSample+20));
 const known=source.reduce((s,a)=>s+activeCars.filter(c=>{const r=a.rows.find(r=>r.entry.car===c);return r?.available&&r.starts>0;}).length,0);
 const coverage=source.length&&activeCars.length?known/(source.length*activeCars.length):0;
 const coveragePoints=Math.round(10*coverage),linePoints=lineReady?5:0;
 const parts=[{label:'上位の支持',points:upperPoints,max:40},{label:'相手の支持',points:thirdPoints,max:20},{label:'標本の厚み',points:samplePoints,max:25},{label:'比較資料の充足',points:coveragePoints,max:10},{label:'並びの確認',points:linePoints,max:5}];
 const raw=parts.reduce((s,p)=>s+p.points,0);let cap=100;const limits:string[]=[];
 function limit(value:number,reason:string){cap=Math.min(cap,value);limits.push(reason);}
 if(minimumSample<5)limit(45,'根拠に使った最少出走数が5走未満：上限45点');
 else if(minimumSample<10)limit(60,'根拠に使った最少出走数が10走未満：上限60点');
 else if(minimumSample<20)limit(75,'根拠に使った最少出走数が20走未満：上限75点');
 if(!lineReady)limit(70,'並び未確認：上限70点');
 const primaryCount=sourceIds.filter(id=>id==='type'||id==='role').length;
 if(primaryCount===1)limit(75,'種別・役割の主軸が1項目：上限75点');
 if(primaryCount===0)limit(sourceIds.includes('length')?60:35,sourceIds.includes('length')?'周長・参考項目による暫定案：上限60点':'同バンク中心の暫定案：上限35点');
 return {version:CONFIDENCE_VERSION,score:Math.max(0,Math.min(cap,raw)),raw,cap,parts,limits,minimumSample,sourceIds,definition:'印・標本・並びの根拠充足度。的中確率・期待回収率ではありません。'};
}
