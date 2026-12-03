import type {Race} from './bank.ts';

export const STRENGTH_MODEL='INDEPENDENT_REFERENCE_V2_3';
export const STRENGTH_EVIDENCE={
 id:'f2-first-day',label:'F2・初日',mark:'◆ 的中得意',
 discovery:{period:'2026年2月',races:331,hits:68,hitRate:20.54380664652568,meanPoints:8.598187311178247,roi:195.63845050215207},
 confirmation:{period:'2026年3〜4月',races:700,hits:161,hitRate:23,meanPoints:8.84,roi:66.53038138332256,cost:618800,returned:411690},
 baseline:{races:4221,hits:683,hitRate:16.180999763089314,meanPoints:9.52712627339493},
 cutoff:'2026-04-30',
 description:'的中しやすさの過去傾向。利益が出やすい条件・購入推奨ではありません。',
} as const;

// Only pre-race metadata and the frozen primary prediction context are used.
// Do not backfill a validated label into its own discovery/confirmation period.
export function referenceStrength(race:Pick<Race,'date'|'grade'|'day'>,context:{start:string;basis:string;points:number;model?:string}){
 if(context.start!=='2025-01-01'||context.basis!=='primary'||context.points<=0||context.model!==STRENGTH_MODEL)return null;
 if(race.date<=STRENGTH_EVIDENCE.cutoff||race.grade!=='F2'||race.day!==1)return null;
 return STRENGTH_EVIDENCE;
}

export type StrengthEvidence={id:string;label:string;mark:string;confirmation:{period:string;races:number;hits:number;hitRate:number;meanPoints:number;roi:number;priced?:number};baseline:{races:number;hits:number;hitRate:number;meanPoints:number};cutoff:string;description:string};
export function strengthDescription(e:StrengthEvidence){
 return `${e.label}：${e.confirmation.period} ${e.confirmation.races}レース中${e.confirmation.hits}的中（${e.confirmation.hitRate.toFixed(1)}%）。全体${e.baseline.hitRate.toFixed(1)}%。平均${e.confirmation.meanPoints.toFixed(2)}点、回収率${e.confirmation.roi.toFixed(1)}%${e.confirmation.priced!==undefined&&e.confirmation.priced!==e.confirmation.races?`（払戻確認${e.confirmation.priced}レース）`:''}。${e.description}`;
}
