import type {Entry,Race} from './bank.ts';
import type {Ticket} from './reference-tickets.ts';
import {raceTypeKey,verifiedRaceClass} from './race-type.ts';
import {combinedOdds} from './combined-odds.ts';
import {sameOddsRoster,type RaceOdds} from './race-odds.ts';

export const S_CLASS_PURCHASE_RULE={id:'S7_F1_SYNTHETIC_15_6_V1',model:'INDEPENDENT_REFERENCE_V2_4',start:'2025-01-01',minimum:15.6} as const;
export const CHALLENGE_PURCHASE_RULE={...S_CLASS_PURCHASE_RULE,id:'A3_7_SEMI_322_SYNTHETIC_3_V1',minimum:3} as const;
export function purchaseRuleInfo(ruleId:string){return ruleId===CHALLENGE_PURCHASE_RULE.id?{label:'チャレンジ',minimum:3,scope:'チャレンジ準決勝・7車・3−2−2',evidence:'2026年8〜10月の公開確定オッズによる遡及比較。各組100円で85レース・11的中、回収率162.89％。全ライン構成を比較した後に選んだ暫定条件です。'}:{label:'S級',minimum:15.6,scope:'F1・S級・7車',evidence:'2026年8〜10月の公開確定オッズによる遡及比較。各組100円で382レース・12的中、回収率166.52％。対象内の9月3レースは価格未取得。'};}
export type SClassDecision={status:'candidate'|'skip'|'reference-in'|'reference-out'|'waiting'|'unassessed'|'out-of-scope';inside:boolean|null;synthetic:number|null;points:number;reason:string;ruleId:string;deadlineAt?:number;freshUntil?:number};
export function currentSClassDecision(d:SClassDecision,now=Date.now()):SClassDecision{
 if(d.status!=='candidate'&&d.status!=='skip')return d;
 if(d.deadlineAt!==undefined&&now>=d.deadlineAt)return {...d,status:d.inside?'reference-in':'reference-out',reason:'締切後の参考照合です。この価格で購入できた記録ではありません。'};
 if(d.freshUntil!==undefined&&now>=d.freshUntil)return {...d,status:'waiting',reason:'オッズ取得から3分が経過しました。再取得してから判定します。'};
 return d;
}
export function sClassDecisionLabel(d?:SClassDecision|null){
 if(!d||d.status==='out-of-scope')return '';
 return purchaseRuleInfo(d.ruleId).label+' '+({candidate:'購入候補',skip:'見送り','reference-in':'参考：条件内','reference-out':'参考：条件外',waiting:'確認待ち',unassessed:'未判定'} as const)[d.status];
}

// Only price selection is added. No result, predicted probability, or ticket edits enter this rule.
type PurchaseInput={race:Race;entries:Entry[];tickets:Ticket[];market:RaceOdds|null;model:string;start:string;standard:boolean;pending?:boolean;unit?:number;now?:number};
export function sClassPurchaseDecision(input:PurchaseInput):SClassDecision{return evaluatePurchase(input,false);}
export function challengePurchaseDecision(input:PurchaseInput):SClassDecision{return evaluatePurchase(input,true);}
export function purchaseDecision(input:PurchaseInput):SClassDecision{return verifiedRaceClass(input.entries.filter(e=>!e.absent))==='A3'?challengePurchaseDecision(input):sClassPurchaseDecision(input);}
function evaluatePurchase(input:PurchaseInput,challenge:boolean):SClassDecision{
 const rule=challenge?CHALLENGE_PURCHASE_RULE:S_CLASS_PURCHASE_RULE,{race,entries,market}=input;
 const base={ruleId:rule.id,inside:null,synthetic:null,points:new Set(input.tickets.map(t=>t.join('-'))).size};
 const active=entries.filter(e=>!e.absent);
 const bucket=verifiedRaceClass(active);
 if(active.length!==7||bucket!==(challenge?'A3':'S')||(!challenge&&(race.grade??'').normalize('NFKC').trim()!=='F1')||(challenge&&raceTypeKey(race.type,bucket)!=='A3|準決勝'))return {...base,status:'out-of-scope',reason:challenge?'チャレンジ・7車・準決勝に限定したルールです。':'F1・S級・7車立てに限定したルールです。'};
 if(challenge){
  const lines=race.lines, cars=lines?.flat()??[],expected=new Set(active.map(e=>e.car));
  if(!lines?.length)return {...base,status:'waiting',reason:'ライン構成を確認してから判定します。'};
  if(cars.length!==7||new Set(cars).size!==7||cars.some(car=>!expected.has(car)))return {...base,status:'waiting',reason:'並びと出走表が一致しません。再取得してから判定します。'};
  if(lines.map(line=>line.length).sort((a,b)=>b-a).join('-')!=='3-2-2')return {...base,status:'out-of-scope',reason:'チャレンジ準決勝の3−2−2構成に限定したルールです。'};
 }
 if(input.pending)return {...base,status:'waiting',reason:'出走表・並びを確認中です。'};
 if(input.model!==rule.model||input.start!==rule.start||!input.standard)return {...base,status:'unassessed',reason:'従来4項目モデル専用の過去検証です。16項目モデル・新方式・別集計には流用せず、購入判定は未評価です。'};
 if(!input.tickets.length)return {...base,status:'unassessed',reason:'標準中心案の買い目がありません。'};
 const name=(v:string)=>v.replace(/\s/g,'').normalize('NFKC');
 const known=!!market&&market.status!=='unavailable'&&sameOddsRoster(market,race.id,entries)&&active.every(e=>market.entries.some(m=>m.car===e.car&&name(m.name)===name(e.name)));
 const aggregate=combinedOdds(input.tickets,known?market.odds:{},input.unit??100);
 if(!aggregate.unitValid||aggregate.status==='invalid')return {...base,status:'unassessed',reason:'組番と100円単位の試算金額を確認してください。'};
 if(!known||aggregate.status!=='ready'||aggregate.synthetic===null)return {...base,status:'waiting',reason:'中心案の全組番のオッズを取得してから判定します。'};
 // Correct only binary floating-point error at the inclusive boundary, never display rounding.
 const synthetic=aggregate.synthetic,inside=synthetic>=rule.minimum-4*Number.EPSILON*rule.minimum,now=input.now??Date.now();
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(now));
 const deadline=market.deadline?Date.parse(market.deadline):NaN;
 const closed=market.confirmed||race.date<today||(Number.isFinite(deadline)&&now>=deadline);
 const value={...base,synthetic,inside};
 if(closed)return {...value,status:inside?'reference-in':'reference-out',reason:'確定後・締切後の参考照合です。この価格で購入できた記録ではありません。'};
 if(!Number.isFinite(deadline))return {...value,status:'waiting',reason:'締切時刻を確認してから購入判断を表示します。'};
 const fetched=Date.parse(market.fetchedAt);
 if(!Number.isFinite(fetched)||now-fetched>=180000||fetched>now+60000)return {...value,status:'waiting',reason:'オッズの取得時刻が古いか未確認です。再取得してから判定します。'};
 return {...value,deadlineAt:deadline,freshUntil:fetched+180000,status:inside?'candidate':'skip',reason:inside?`合成${rule.minimum}倍以上です。表示中の中心案全点を同額で買う条件に一致しました。`:`合成${rule.minimum}倍未満のため、この購入ルールでは見送ります。`};
}
