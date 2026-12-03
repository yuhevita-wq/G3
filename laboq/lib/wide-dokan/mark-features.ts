import type {History,Race,Entry} from '../bank.ts';
import {haruqMarks} from '../haruq-theory.ts';

export type MarkCatalog={tracks:string[];types:string[]};

export function wideMarkAxes(race:Race,records:{entry:Entry;history:History[]}[],catalog:MarkCatalog){
 return haruqMarks(records.map(row=>({...row,matched:row.history.length>0})),race,catalog.tracks,catalog.types);
}

export function markedWidePair(axes:ReturnType<typeof wideMarkAxes>,axisId:string,symbols:string){
 const axis=axes.find(item=>item.id===axisId);
 const cars=[...symbols].map(symbol=>axis?.rows.find(row=>row.mark===symbol&&!row.entry.absent)?.entry.car);
 if(cars.length!==2||cars[0]===undefined||cars[1]===undefined||cars[0]===cars[1])return null;
 return [cars[0],cars[1]].sort((a,b)=>a-b).join('-');
}

export function wideMarkFeatures(race:Race,records:{entry:Entry;history:History[]}[],pairs:string[],catalog:MarkCatalog,axes=wideMarkAxes(race,records,catalog)){
 const cars=pairs.map(pair=>pair.split('-').map(Number));
 const axisCar=cars[0]?.find(car=>cars[1]?.includes(car));
 if(axisCar===undefined)return null;
 const partners=cars.map(pair=>pair.find(car=>car!==axisCar)!);
 const features=new Set<string>();
 const perPair=cars.map(()=>new Set<string>());
 const field=records.filter(row=>!row.entry.absent).length;
 if(field===7||field===9)features.add(field+'車');
 if(race.grade)features.add(race.grade);
 if(race.lines?.length){
  const same=cars.filter(pair=>race.lines!.some(line=>pair.every(car=>line.includes(car)))).length;
  features.add(`同ライン${same}点`);
  cars.forEach((pair,i)=>perPair[i].add(race.lines!.some(line=>pair.every(car=>line.includes(car)))?'組番が同ライン':'組番が別ライン'));
  const line=race.lines.find(line=>line.includes(axisCar));
  const position=line?.indexOf(axisCar);
  if(position!==undefined&&line)features.add(line.length===1?'軸が単騎':position===0?'軸が先頭':position===1?'軸が番手':'軸が3番手以降');
 }
 let marked=0,upper=0,partnerUpper=0;
 for(const axis of axes){
  const marks=new Map(axis.rows.map(row=>[row.entry.car,row.mark]));
  const anchor=marks.get(axisCar);
  const isUpper=(mark:string|undefined)=>mark==='◎'||mark==='○';
  if(anchor==='◎'||anchor==='○'||anchor==='▲'||anchor==='△'){
   marked++;
   features.add(`${axis.name}で軸${anchor}`);
  }
  if(isUpper(anchor)){
   upper++;
   features.add(`${axis.name}で軸が上位印`);
  }
  partners.forEach((car,i)=>{
   const mark=marks.get(car);
   if(mark&&mark!=='—')perPair[i].add(`${axis.name}で相手${mark}`);
   if(isUpper(mark))perPair[i].add(`${axis.name}で相手が上位印`);
   if(isUpper(mark)&&isUpper(anchor))perPair[i].add(`${axis.name}で両車が上位印`);
  });
  if(partners.every(car=>isUpper(marks.get(car)))){
   partnerUpper++;
   features.add(`${axis.name}で相手2人が上位印`);
  }
 }
 if(marked>=2)features.add('軸に印が2軸以上');
 if(marked>=3)features.add('軸に印が3軸以上');
 if(upper>=2)features.add('軸に上位印が2軸以上');
 if(partnerUpper>=2)features.add('相手2人に上位印が2軸以上');
 return {race:features,tickets:perPair.map(ticket=>new Set([...features,...ticket]))};
}
