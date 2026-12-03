import {RELAXATION_VERSION,relaxationContains,relaxedVehicleTickets,type RelaxedCandidate} from './haruq-relaxation.ts';
export type ReturnEvidence={races:number;hits:number;points:number;stake:number;paid:number};
export type RelaxationCell={fit:ReturnEvidence;check:ReturnEvidence};
export type RelaxationParameters={id:string;minimumFit:number;minimumCheck:number;minimumRoi:number;capture:'lower'|'rate'};
export type HaruqPolicy={version:string;sourceCommit:string;sourceId?:string;parameters:RelaxationParameters;cells:Record<string,RelaxationCell>};
export const RELAXATION_POLICIES:RelaxationParameters[]=[60,100].flatMap(minimumFit=>[1,1.05].flatMap(minimumRoi=>(['lower','rate'] as const).map(capture=>({id:`capture-${capture}-n${minimumFit}-r${minimumRoi}`,minimumFit,minimumCheck:minimumFit===60?30:50,minimumRoi,capture}))));
const roi=(e:ReturnEvidence)=>e.stake?e.paid/e.stake:0;
const rate=(e:ReturnEvidence)=>e.races?e.hits/e.races:0;
function lower(e:ReturnEvidence){if(!e.races)return 0;const p=rate(e),n=e.races,z=1.96,d=1+z*z/n;return Math.max(0,(p+z*z/(2*n)-z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n)))/d);}
export function judgeRelaxation(c:RelaxedCandidate,policy:HaruqPolicy){
 if(!c.available)return {candidate:c,eligible:false,reason:c.reason,cell:null,context:null,capture:0};
 // Specificity/support first; never choose a broader profitable cell after a
 // supported fine cell fails the return check.
 const context=c.contexts.find(k=>{const s=policy.cells[k];return s&&s.fit.races>=policy.parameters.minimumFit&&s.check.races>=policy.parameters.minimumCheck;}),cell=context?policy.cells[context]:null;
 if(!cell)return {candidate:c,eligible:false,reason:'同じ価格・点数条件の過去標本が不足',cell:null,context:null,capture:0};
 const eligible=roi(cell.fit)>policy.parameters.minimumRoi&&roi(cell.check)>policy.parameters.minimumRoi;
 const capture=policy.parameters.capture==='lower'?Math.min(lower(cell.fit),lower(cell.check)):rate(cell.check);
 return {candidate:c,eligible,reason:eligible?'1〜2月と3月の両方で投資を上回る払戻を確認':'同じ価格・点数条件で利益を維持できず',cell,context,capture};
}
export function chooseHaruqRelaxation(candidates:RelaxedCandidate[],policy:HaruqPolicy){
 if(policy.version!==RELAXATION_VERSION)throw Error('券種選択ルールの版を確認してください');
 const options=candidates.map(c=>judgeRelaxation(c,policy)),qualified=options.filter(x=>x.eligible),equivalent=new Map<string,typeof qualified[number]>();
 for(const option of qualified){const key=option.candidate.coverageHex,previous=equivalent.get(key);if(!previous||roi(option.cell!.check)>roi(previous.cell!.check)||roi(option.cell!.check)===roi(previous.cell!.check)&&(option.candidate.points<previous.candidate.points||option.candidate.points===previous.candidate.points&&option.candidate.id.localeCompare(previous.candidate.id)<0))equivalent.set(key,option);}
 const eligible=[...equivalent.values()];
 const broadest=eligible.filter(a=>!eligible.some(b=>b!==a&&b.candidate.coverageHex!==a.candidate.coverageHex&&relaxationContains(b.candidate,a.candidate)));
 broadest.sort((a,b)=>b.capture-a.capture||b.candidate.coverageCount-a.candidate.coverageCount||roi(b.cell!.check)-roi(a.cell!.check)||a.candidate.points-b.candidate.points||a.candidate.id.localeCompare(b.candidate.id));
 const chosen=broadest[0]??null,tickets=chosen?relaxedVehicleTickets(chosen.candidate):[];
 return {version:RELAXATION_VERSION,status:chosen?'research_candidate' as const:'skip' as const,familyId:chosen?.candidate.id??null,kind:chosen?.candidate.kind??null,tickets,unit:100,stake:tickets.length*100,reasons:chosen?[`${chosen.candidate.meaning}。比較条件で利益を維持する候補の中から、緩められる決着を優先。`]:[candidates.some(c=>c.sourcePoints)?'このレースの価格・点数条件で、標本数と実収支の条件を満たす券種がありません':'ハルQの元買い目を生成できません'],validation:'known_final_odds_research' as const,chosen,options};
}
