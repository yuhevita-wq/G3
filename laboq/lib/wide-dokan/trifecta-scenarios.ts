import trained from '../../research/trifecta-scenario-coefficients.json' with {type:'json'};
import type {TrifectaProfiles} from './trifecta-order.ts';

type Order=[number,number,number];
type Slot=0|1|2;
type Rider=TrifectaProfiles[number];
type ScoredOrder={cars:Order;probability:number};
const slots=[0,1,2] as const;
const splitSlots=[[0,1],[0,2],[1,2]] as const;
const comparisonScore=(probability:number)=>Math.round(probability*1e12);
const sum=(values:readonly number[])=>values.reduce((total,value)=>total+value,0);

// The feature order and coefficients match the 2026-03 to 2026-06 research fit.
function scenarioProbabilities(profiles:TrifectaProfiles){
 const count=profiles.length;
 const logRates=new Map(profiles.map(rider=>[rider,rider.rates.map(rate=>Math.log(Math.max(rate,1e-6)*count))]));
 const strength=(rider:Rider)=>logRates.get(rider)![0];
 const totalWin=sum(profiles.map(rider=>Math.exp(strength(rider))));
 const lineFeatures=profiles.map(rider=>{
  const teammates=profiles.filter(other=>other.line===rider.line&&other!==rider);
  const rivals=profiles.filter(other=>other.line!==rider.line);
  const mateStrength=Math.max(0,...teammates.map(strength));
  const rivalStrength=Math.max(0,...rivals.map(strength));
  const teamWin=sum(teammates.map(other=>Math.exp(strength(other))));
  const lineWin=(teamWin+Math.exp(strength(rider)))/totalWin;
  // Tied win rates share the same relative rank.
  const lower=profiles.filter(other=>other.rates[0]<rider.rates[0]).length;
  const tied=profiles.filter(other=>other.rates[0]===rider.rates[0]).length;
  const relative=(lower+(tied-1)/2)/(count-1);
  return [
   ...logRates.get(rider)!,Number(rider.role==='lead'),Number(rider.role==='second'),
   Number(rider.role==='tail'),Number(rider.role==='solo'),teammates.length,
   relative,teamWin/(teammates.length+1),mateStrength,rivalStrength,lineWin,
   Number(rider.role==='tail')*lineWin,
   Number(rider.role==='second')*(mateStrength-strength(rider)),
   Number(rider.role==='lead')*(mateStrength-strength(rider)),
  ];
 });

 const conditional=(prior:readonly Rider[])=>{
  const coefficients=trained.line[prior.length];
  const logits=profiles.map((rider,index)=>{
   if(prior.includes(rider))return -Infinity;
   const features=[...lineFeatures[index]];
   for(const earlier of prior){
    const same=earlier.line===rider.line;
    const delta=rider.position-earlier.position;
    features.push(Number(same),Number(same&&delta>0),Number(same&&delta<=0),
     Number(same&&Math.abs(delta)===1),Number(same)*(strength(rider)-strength(earlier)),Number(same&&delta===1));
   }
   if(prior.length===2){
    const [first,second]=prior;
    features.push(Number(first.line===rider.line&&second.line===rider.line),
     Number(first.line!==rider.line&&second.line!==rider.line),
     Number(first.line===second.line&&first.line===rider.line));
   }
   return coefficients.reduce((total,weight,index)=>total+weight*features[index],0);
  });
  const max=Math.max(...logits);
  const weights=logits.map(value=>Math.exp(value-max));
  const total=sum(weights);
  return new Map(profiles.map(({car},index)=>[car,weights[index]/total]));
 };

 const first=conditional([]);
 const seconds=new Map<number,ReturnType<typeof conditional>>();
 const thirds=new Map<number,Map<number,ReturnType<typeof conditional>>>();
 const riderByCar=new Map(profiles.map(rider=>[rider.car,rider]));
 return ([a,b,c]:Order)=>{
  if(!seconds.has(a))seconds.set(a,conditional([riderByCar.get(a)!]));
  if(!thirds.has(a))thirds.set(a,new Map());
  const afterFirst=thirds.get(a)!;
  if(!afterFirst.has(b))afterFirst.set(b,conditional([riderByCar.get(a)!,riderByCar.get(b)!]));
  return first.get(a)!*seconds.get(a)!.get(b)!*afterFirst.get(b)!.get(c)!;
 };
}

export function usesTrifectaScenarios(date:string,fieldSize:number){
 // Keep races through the training cutoff on the previous method.
 return date>trained.trainingEnd&&fieldSize>=5&&fieldSize<=9;
}

export function selectTrifectaScenario(profiles:TrifectaProfiles,wide:readonly string[]){
 if(wide.length!==2)return null;
 const [firstPair,secondPair]=wide.map(pair=>pair.split('-').map(Number));
 const anchor=firstPair.find(car=>secondPair.includes(car));
 const partners=[firstPair.find(car=>car!==anchor),secondPair.find(car=>car!==anchor)];
 if(anchor===undefined||partners.some(car=>car===undefined))return null;
 const [b,c]=partners as [number,number];
 const core=new Set([anchor,b,c]);
 if(core.size!==3||[...core].some(car=>!profiles.some(rider=>rider.car===car)))return null;
 const extra=profiles.filter(rider=>!core.has(rider.car))
  .sort((a,b)=>sum(b.rates)-sum(a.rates)||a.car-b.car)[0];
 if(!extra)return null;
 const d=extra.car;
 const others=[b,c,d];
 const probability=scenarioProbabilities(profiles);
 const rank=new Map(profiles.map((rider,index)=>[rider.car,index]));
 const byScore=(a:ScoredOrder,b:ScoredOrder)=>comparisonScore(b.probability)-comparisonScore(a.probability)||
  rank.get(a.cars[0])!-rank.get(b.cars[0])!||rank.get(a.cars[1])!-rank.get(b.cars[1])!||
  rank.get(a.cars[2])!-rank.get(b.cars[2])!;
 const ranked=slots.map(slot=>[[b,c],[b,d],[c,d]].map(([x,y])=>{
  const forward:Order=slot===0?[anchor,x,y]:slot===1?[x,anchor,y]:[x,y,anchor];
  const reverse:Order=slot===0?[anchor,y,x]:slot===1?[y,anchor,x]:[y,x,anchor];
  return [forward,reverse].map(cars=>({cars,probability:probability(cars)}));
 }));
 const make=(positions:readonly Slot[],orders:ScoredOrder[])=>({
  anchor,others,positions,probability:sum(orders.map(order=>order.probability)),
 });
 const forms=[
  ...slots.map(slot=>make([slot],ranked[slot].flat())),
  ...splitSlots.map(positions=>make(positions,positions.flatMap(slot=>ranked[slot].map(pair=>pair.toSorted(byScore)[0])))),
 ];
 return forms.sort((a,b)=>comparisonScore(b.probability)-comparisonScore(a.probability))[0];
}
