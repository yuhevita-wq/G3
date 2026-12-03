import type {Entry} from './bank.ts';
import type {Ticket} from './reference-tickets.ts';
import {type RelaxedCandidate} from './haruq-relaxation.ts';
import {BET_KINDS,ticketKey,exclusiveSynthetic,type BetKind,type SevenMarkets,type VehicleTicket} from './seven-markets.ts';
export const OFFER_VERSION='HARUQ_THEORETICAL_OFFERS_V3';
export const OFFER_OBJECTIVES=['profit','return','all'] as const;
export type OfferObjective=typeof OFFER_OBJECTIVES[number];
export type PodiumCell={opportunities:number;hits:number};
export type PodiumModel={version:string;sourceId:string;trainingEnd:string;trainingPeriod:string;alpha:number;cells:Record<string,PodiumCell>;races:number;calibrated:false};
export function seedRoles(base:readonly Ticket[]){const roles:Record<number,number>={};for(const t of base)for(let i=0;i<3;i++)roles[t[i]]=(roles[t[i]]??0)|(1<<i);return roles;}
export function podiumContexts(p:readonly number[],roles:Record<number,number>,n:number,lines:number[][]|null){
 const locate=(car:number)=>lines?.findIndex(l=>l.includes(car))??-1,ls=p.map(locate),shape=ls.some(x=>x<0)?'unknown':ls[0]===ls[1]&&ls[1]===ls[2]?'same':ls[0]===ls[1]?'12':ls[0]===ls[2]?'13':ls[1]===ls[2]?'23':'separate',field=String(n),coarse=field+'/'+p.map(c=>roles[c]??0).join('.');return [field,coarse,coarse+'/'+shape];
}
export function possiblePodiums(entries:Entry[]){const cars=entries.filter(e=>!e.absent).map(e=>e.car),out:Ticket[]=[];for(const a of cars)for(const b of cars)for(const c of cars)if(a!==b&&a!==c&&b!==c)out.push([a,b,c]);return out;}
export function podiumDistribution(base:readonly Ticket[],entries:Entry[],lines:number[][]|null,model:PodiumModel|null){
 const ps=possiblePodiums(entries),roles=seedRoles(base),n=entries.filter(e=>!e.absent).length;
 if(!model||model.version!==OFFER_VERSION||!model.cells[String(n)]?.opportunities)return null;
 const broad=model.cells[String(n)],prior=broad.hits/broad.opportunities;
 const rows=ps.map(p=>{const contexts=podiumContexts(p,roles,n,lines);let weight=prior,support=broad;
  for(const key of contexts.slice(1)){const cell=model.cells[key];if(cell){weight=(cell.hits+model.alpha*weight)/(cell.opportunities+model.alpha);support=cell;}}
  return {podium:p,weight,support};});
 const sum=rows.reduce((s,r)=>s+r.weight,0);if(!(sum>0))return null;
 return rows.map(r=>({...r,p:r.weight/sum}));
}
export function winningKeys(kind:BetKind,p:readonly number[],frames:Record<number,number>){
 const ts=kind==='wide'?[[p[0],p[1]],[p[0],p[2]],[p[1],p[2]]]:[p.slice(0,kind==='trifecta'||kind==='trio'?3:2)];
 return ts.map(t=>ticketKey(kind,kind.startsWith('frame')?t.map(c=>frames[c]):t)).filter((k):k is string=>!!k);
}
export type TheoreticalRow={kind:BetKind;key:string;families:string[];meanings:string[];quote:{low:number;high:number}|null;probability:number|null;returnLow:number|null;returnHigh:number|null;profitLow:number|null;profitHigh:number|null;support:number|null;wins:number|null;priceStatus:string;selected:boolean};
export function theoreticalOffers(input:{base:readonly Ticket[];entries:Entry[];lines:number[][]|null;candidates:RelaxedCandidate[];book:SevenMarkets;model:PodiumModel|null;objective?:OfferObjective}){
 const {base,entries,lines,candidates,book,model}=input,objective=input.objective??'profit';if(!OFFER_OBJECTIVES.includes(objective))throw Error('表示する理論値の基準を確認してください');
 const distribution=podiumDistribution(base,entries,lines,model),probabilities=new Map<string,number>();
 if(distribution)for(const d of distribution)for(const kind of BET_KINDS)for(const key of winningKeys(kind,d.podium,book.frameByCar)){const id=kind+':'+key;probabilities.set(id,(probabilities.get(id)??0)+d.p);}
 const byKey=new Map<string,TheoreticalRow>(),active=entries.filter(e=>!e.absent).length,roles=seedRoles(base);
 for(const candidate of candidates){if(candidate.kind==='trifecta'&&candidate.id!=='trifecta-original')continue;const market=book.markets[candidate.kind];if(market?.status==='not_offered')continue;
  for(const key of candidate.keys){const id=candidate.kind+':'+key,existing=byKey.get(id);if(existing){existing.families.push(candidate.label);existing.meanings.push(candidate.meaning);continue;}
   const q=market?.quotes[key]??null,p=distribution?(probabilities.get(id)??0):null,ratio=p!==null&&q?p*q.low:null,high=p!==null&&q?p*q.high:null;
   // Support describes fitted podium-pattern opportunities, not independent race count.
   const carValues=key.split('-').map(Number),sample=candidate.kind==='trifecta'?model?.cells[podiumContexts(carValues,roles,active,lines)[2]]:model?.cells[String(active)];
   byKey.set(id,{kind:candidate.kind,key,families:[candidate.label],meanings:[candidate.meaning],quote:q,probability:p,returnLow:ratio,returnHigh:high,profitLow:ratio===null?null:100*(ratio-1),profitHigh:high===null?null:100*(high-1),support:sample?.opportunities??null,wins:sample?.hits??null,priceStatus:market?.phase==='final'?'確定オッズ・事後比較':market?.phase==='pre_race'?'発走前取得':'時点未確認',selected:false});
  }
 }
 const rows=[...byKey.values()],scored=rows.filter(r=>r.profitLow!==null),sortReturn=(a:TheoreticalRow,b:TheoreticalRow)=>b.returnLow!-a.returnLow!||BET_KINDS.indexOf(a.kind)-BET_KINDS.indexOf(b.kind)||a.key.localeCompare(b.key),positive=scored.filter(r=>r.profitLow!>0),groups=BET_KINDS.map(kind=>{const rs=positive.filter(r=>r.kind===kind);return {kind,profit:rs.reduce((s,r)=>s+r.profitLow!,0),rows:rs};}).sort((a,b)=>b.profit-a.profit||BET_KINDS.indexOf(a.kind)-BET_KINDS.indexOf(b.kind));
 let selected:TheoreticalRow[]=objective==='return'?scored.slice().sort(sortReturn).slice(0,1):objective==='all'?positive:groups[0]?.rows??[];
 let reason=objective==='return'?'生成候補の中で、1点あたりの理論回収率が最大の組番です。':objective==='all'?'券種をまたいで、理論利益がプラスの組番を全て表示します。':'券種ごとに理論利益がプラスの組番をまとめ、合計理論利益が最大の券種を表示します。';
 if(!selected.length&&scored.length){selected=scored.slice().sort(sortReturn).slice(0,1);reason='プラスの理論利益がある候補はありません。候補内で理論回収率が最も高い組番を、数値を隠さず表示します。';}
 if(!selected.length&&rows.length){selected=rows.slice(0,1);reason='推定確率または実オッズを確認できないため理論値は未算出です。元の買い目から生成した組番は表示します。';}
 if(!rows.length)reason=base.length?'発売を確認できる組番がありません。未発売や枠番の取得状況を確認してください。':'元の印・生成規則から買い目を生成できません。別の予想へは切り替えていません。';
 const ids=new Set(selected.map(r=>r.kind+':'+r.key));for(const r of rows)r.selected=ids.has(r.kind+':'+r.key);
 rows.sort((a,b)=>Number(b.selected)-Number(a.selected)||(a.returnLow===null&&b.returnLow===null?BET_KINDS.indexOf(a.kind)-BET_KINDS.indexOf(b.kind)||a.key.localeCompare(b.key):a.returnLow===null?1:b.returnLow===null?-1:sortReturn(a,b)));
 const tickets:VehicleTicket[]=selected.map(r=>({kind:r.kind,key:r.key,unit:100,signals:r.families})),stake=100*selected.length,allScored=selected.length>0&&selected.every(r=>r.returnLow!==null),expectedPayout=allScored?100*selected.reduce((s,r)=>s+r.returnLow!,0):null,expectedPayoutHigh=allScored?100*selected.reduce((s,r)=>s+r.returnHigh!,0):null;
 const markets=BET_KINDS.map(kind=>{const rs=rows.filter(r=>r.kind===kind),ps=rs.filter(r=>r.profitLow!==null&&r.profitLow>0);return{kind,candidates:rs.length,positive:ps.length,profit:ps.length?ps.reduce((s,r)=>s+r.profitLow!,0):null,bestReturn:rs.filter(r=>r.returnLow!==null).sort(sortReturn)[0]?.returnLow??null};});
 const kinds=[...new Set(selected.map(r=>r.kind))],synthetic=kinds.length===1&&selected.every(r=>r.quote)?exclusiveSynthetic(kinds[0],selected.map(r=>r.quote!)):null;
 return {version:OFFER_VERSION,objective,status:tickets.length?'theoretical_offer' as const:'generation_unavailable' as const,validation:'uncalibrated_theory_user_decides' as const,tickets,rows,markets,unit:100,stake,expectedPayout,expectedPayoutHigh,expectedProfit:expectedPayout===null?null:expectedPayout-stake,expectedProfitHigh:expectedPayoutHigh===null?null:expectedPayoutHigh-stake,theoreticalReturn:expectedPayout!==null&&stake?expectedPayout/stake:null,synthetic,reasons:[reason,'理論値は過去の着順傾向からの未較正推定です。実測利益や購入の指示ではありません。'],modelTraining:model?.trainingPeriod??null,sourceId:model?.sourceId??null,probabilityMass:distribution?.reduce((s,r)=>s+r.p,0)??null};
}
