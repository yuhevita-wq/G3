import type {Race} from './bank.ts';
import type {EvidenceAxis} from './composite-reference.ts';
import {referenceStrength,STRENGTH_MODEL,type StrengthEvidence} from './reference-strength.ts';
import rules from './reference-strength-pattern-data.json' with {type:'json'};
export type StrengthPrediction={axes:EvidenceAxis[];heads:number[];lineReady:boolean;model:string};

export function strengthPatternFeatures(race:Race,prediction:StrengthPrediction):Record<string,string|number>{
 const axes=prediction.axes,valid=(a:EvidenceAxis)=>a.rows.filter(r=>r.available&&r.starts>0&&!r.entry.absent);
 const pair=(id:string)=>{const a=axes.find(a=>a.id===id);return a?valid(a).filter(r=>r.mark==='◎'||r.mark==='○').map(r=>r.entry.car).sort((a,b)=>a-b):[];};
 const sameLine=(cars:number[])=>prediction.lineReady&&cars.length===2&&!!race.lines?.some(line=>cars.every(c=>line.includes(c)));
 const type=pair('type'),role=pair('role');
 const roleRows=axes.find(a=>a.id==='role'),rates=roleRows?valid(roleRows).map(r=>100*(r.first+r.second)/r.starts).sort((a,b)=>b-a):[];
 const gap=rates.length>=2?rates[0]-rates[1]:null;
 const cars=[...new Set(axes.flatMap(a=>valid(a).map(r=>r.entry.car)))];
 return {
  grade:race.grade,day:race.day>=4?'4日目以上':`${race.day}日目`,
  typeRolePair:type.length!==2||role.length!==2?'資料不足':type.join('-')===role.join('-')?'◎○の組一致':'◎○の組不一致',
  headsRelation:prediction.heads.length===2?(sameLine(prediction.heads)?'同ライン2人':'別線2人'):prediction.heads.length>=3?'3人以上':'1人以下',
  typePairLine:sameLine(type)?'同ライン':type.length===2?'別線':'資料不足',
  lengthPairLine:sameLine(pair('length'))?'同ライン':pair('length').length===2?'別線':'資料不足',
  rolePairLine:sameLine(role)?'同ライン':role.length===2?'別線':'資料不足',
  roleGap:gap===null?'資料不足':gap===0?'同率':gap<5?'0超〜5pt未満':gap<15?'5〜15pt未満':'15pt以上',
  primaryHeadAgreement:Math.max(0,...cars.map(car=>axes.filter(a=>a.id!=='track'&&valid(a).some(r=>r.entry.car===car&&r.mark==='◎')).length)),
 };
}

export function referenceStrengthMatches(race:Race,prediction:StrengthPrediction,context:{start:string;basis:string;points:number}):StrengthEvidence[]{
 if(context.start!=='2025-01-01'||context.basis!=='primary'||context.points<=0||prediction.model!==STRENGTH_MODEL)return [];
 const original=referenceStrength(race,{...context,model:prediction.model}),matches:StrengthEvidence[]=original?[original]:[];
 const features=strengthPatternFeatures(race,prediction);
 for(const rule of rules)if(race.date>rule.evidence.cutoff&&rule.fields.every((field,i)=>features[field]===rule.values[i]))matches.push(rule.evidence);
 return matches;
}
