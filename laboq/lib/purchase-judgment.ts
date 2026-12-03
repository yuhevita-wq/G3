import evidence from './purchase-judgment-data.json' with {type:'json'};
import {purchaseProfile} from './purchase-profile.ts';
import type {EvidenceAxis} from './composite-reference.ts';
import type {Entry,Race} from './bank.ts';
export type JudgmentStats={races:number;hits:number;cost:number;returned:number;net:number;roi:number|null;withoutLargestROI:number|null};
export type JudgmentEvidence={status:string;periods:JudgmentStats[];total:JudgmentStats};
export const PURCHASE_JUDGMENT_DATA=evidence;
export function purchaseEvidenceDecision(profileKey:string){
 const state=(evidence.profiles as Record<string,JudgmentEvidence>)[profileKey]??null;
 const a=state?.status??'insufficient';
 const status=a==='good'?'candidate':a==='bad'?'skip':'hold';
 return {state,status};
}
export function judgePurchase(input:{race:Race;axes:EvidenceAxis[];entries:Entry[];heads:number[];model:string;start:string;standard:boolean;pending?:boolean;points:number}){
 const profile=purchaseProfile(input.axes,input.entries,input.race.lines??null,input.heads);
 const {state,status:baseStatus}=purchaseEvidenceDecision(profile.key);
 const reason=input.pending?'出走表・並びを確認中':input.model!==evidence.model?'この予想版は未検証':input.start!==evidence.start||!input.standard?'標準中心案以外の集合は未検証':input.race.date<=evidence.cutoff?'判定基準を作成した期間のため、購入判定を後付けしません':!input.points?'標準中心案の買い目なし':null;
 const status='unassessed' as const;
 return {status,profile,state,observationGroup:baseStatus,reason:reason??'この4状態と市場価格の関係は未検証のため、購入推奨には使用しません。',cutoff:evidence.cutoff,assessment:evidence.assessment};
}
