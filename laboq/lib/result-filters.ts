import {classBucket,RACE_CLASS_LABELS} from './race-type.ts';
import type {Entry,Race} from './bank.ts';
export type ResultFilters={grade:boolean;sameClass:boolean};
export function classScopeLabel(entries:Entry[]){
 const groups=[...new Set(entries.filter(e=>!e.absent).map(e=>classBucket(e.class)))];
 if(!groups.length||groups.every(g=>g===null))return '級区分不明';
 return groups.length===1&&groups[0]!==null?RACE_CLASS_LABELS[groups[0]]:'選手ごとの現在級区分';
}
export function resultFilterLabel(filters:ResultFilters,race:Pick<Race,'grade'|'entries'>){
 return [filters.grade?(race.grade?`${race.grade}限定`:'開催グレード不明'):'全グレード',filters.sameClass?`${classScopeLabel(race.entries??[])}限定`:'全級区分'].join(' ／ ');
}
