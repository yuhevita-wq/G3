// Wide Dokan engine. All monetary amounts are yen. Odds are gross multipliers.
// No inferred market edge is silently invented when independent model probabilities are absent.
export const MIN_UNIT = 100;
export const pairKey = (a,b) => {
  const x=Number(a), y=Number(b);
  if(!Number.isInteger(x)||!Number.isInteger(y)||x===y||x<1||y<1||x>9||y>9) throw new Error('車番は1〜9の異なる2車を指定してください');
  return [x,y].sort((u,v)=>u-v).join('-');
};
export const toYenUnit = value => Math.floor(Number(value)/MIN_UNIT)*MIN_UNIT;
export const wideHit = (pair,top3) => {
  if(!Array.isArray(top3) || top3.length<3) throw new Error('確定1〜3着の情報がありません');
  const [a,b]=pair.split('-').map(Number);
  return top3.map(Number).includes(a) && top3.map(Number).includes(b);
};
export function parsePair(pair){
  const m=String(pair).trim().match(/^(\d)\s*[-=－]\s*(\d)$/);
  if(!m) throw new Error('組番は「1-3」の形式で指定してください');
  return pairKey(m[1],m[2]);
}
export function normalizeEntry(x){
  const pair = x.pair ? parsePair(x.pair) : pairKey(x.a,x.b);
  const minOdds=Number(x.minOdds??x.min_odds),maxOdds=Number(x.maxOdds??x.max_odds);
  if(!(minOdds>=1 && maxOdds>=minOdds && Number.isFinite(maxOdds))) throw new Error(`${pair}: ワイドのオッズ範囲が不正です`);
  const raw=x.modelProbability??x.model_probability;
  const p=raw===undefined||raw===null||String(raw).trim()===''?null:Number(raw);
  if(p!==null && !(p>=0 && p<=1 && Number.isFinite(p))) throw new Error(`${pair}: 独立モデル確率は0〜1で指定してください`);
  const payoutRaw=x.payoutPer100??x.payout_per_100;
  const payoutPer100=(payoutRaw===undefined||payoutRaw===null||String(payoutRaw).trim()==='')?null:Number(payoutRaw);
  if(payoutPer100!==null && (!Number.isFinite(payoutPer100)||payoutPer100<0)) throw new Error(`${pair}: 払戻額が不正です`);
  return {pair,minOdds,maxOdds,modelProbability:p,payoutPer100};
}
export function normalizeRace(raw){
  /** @type {ReturnType<typeof normalizeEntry>[]} */
  const entries=(raw.entries||raw.wideOdds||[]).map(normalizeEntry);
  const keys=entries.map(x=>x.pair);
  if(new Set(keys).size!==keys.length) throw new Error('同じレース内に重複した組番があります');
  const top3=(raw.top3??raw.resultTop3??null);
  if(top3!==null && (!Array.isArray(top3)||top3.length!==3||new Set(top3.map(Number)).size!==3||top3.map(Number).some(n=>!Number.isInteger(n)||n<1||n>9))) throw new Error('着順は異なる3車を指定してください');
  return {
    id:String(raw.id??raw.race_id??'').trim(),
    date:String(raw.date??''), venue:String(raw.venue??''),
    raceNo:String(raw.raceNo??raw.race_no??''),
    entries, top3:top3===null?null:top3.map(Number),
    oddsCapturedAt:String(raw.oddsCapturedAt??raw.odds_captured_at??''),
    source:String(raw.source??''),
    deadline:String(raw.deadline??''),
    settledAt:String(raw.settledAt??raw.settled_at??''),
    oddsObservedAt:String(raw.oddsObservedAt??raw.odds_observed_at??''),
    modelId:String(raw.modelId??raw.model_id??''),
    trainingEnd:String(raw.trainingEnd??raw.training_end??''),
    predictedAt:String(raw.predictedAt??raw.predicted_at??''),
    modelSource:String(raw.modelSource??raw.model_source??'')
  };
}
export function evaluateWide(e,minEdge=1.08){
  if(e.modelProbability===null) return {...e,edgeLow:null,edgeHigh:null,breakEvenLow:1/e.minOdds,status:'確率未入力'};
  const edgeLow=e.modelProbability*e.minOdds;
  const edgeHigh=e.modelProbability*e.maxOdds;
  return {...e,edgeLow,edgeHigh,breakEvenLow:1/e.minOdds,status:edgeLow>=minEdge?'モデル上の候補':'基準未達'};
}
export function sortedCandidates(race,minEdge=1.08){
  return race.entries.map(x=>evaluateWide(x,minEdge)).sort((a,b)=>{
    if(a.edgeLow===null && b.edgeLow!==null) return 1;
    if(a.edgeLow!==null && b.edgeLow===null) return -1;
    return (b.edgeLow??0)-(a.edgeLow??0) || b.minOdds-a.minOdds;
  });
}
/** @typedef {{raceId:string,pair:string,stake:number,top3:number[],won:boolean,outcome:string,payoutPer100:number,payout:number,balance:number,tickets?:{pair:string,stake:number,outcome:string,payout:number,payoutPer100:number}[]}} Leg */
/** @typedef {{seed:number,maxLegs:number,balance:number,status:string,legs:Leg[],createdAt:string}} Session */
/** @returns {Session} */
export function startSession(seed=1000,maxLegs=3){
  if(!Number.isSafeInteger(Number(seed))||Number(seed)<MIN_UNIT||Number(seed)%MIN_UNIT) throw new Error('開始金額は100円単位で指定してください');
  if(!Number.isInteger(Number(maxLegs))||Number(maxLegs)<1||Number(maxLegs)>12) throw new Error('段数は1〜12を指定してください');
  return {seed:Number(seed),maxLegs:Number(maxLegs),balance:Number(seed),status:'active',legs:[],createdAt:new Date().toISOString()};
}
/** @param {Session} session */
export function settleLeg(session,input){
  if(session.status!=='active') throw new Error('終了済みセッションは更新できません');
  if(session.legs.filter(leg=>leg.outcome!=='refunded').length>=session.maxLegs) throw new Error('最終段階に達しています');
  const stake=Number(input.stake);
  if(!Number.isSafeInteger(stake)||stake<MIN_UNIT||stake%MIN_UNIT||stake>session.balance) throw new Error('賭け金が現在資金を超えるか、100円単位ではありません');
  const pair=parsePair(input.pair);
  const raceId=String(input.raceId||'').trim();
  if(!raceId||session.legs.some(leg=>leg.raceId===raceId))throw new Error('レースIDが空欄、または記録済みです');
  const outcome=input.officialOutcome??(wideHit(pair,input.top3)?'hit':'miss');
  if(!['hit','miss','refunded','special'].includes(outcome))throw new Error('公式払戻が確定していません');
  const won=outcome==='hit',refunded=outcome==='refunded';
  const pay=Number(input.payoutPer100);
  if((won||outcome==='special') && (!Number.isFinite(pay)||pay<(won?100:1)||!Number.isInteger(pay))) throw new Error('的中時は公式の確定払戻（100円あたり）が必要です');
  const payout=refunded?stake:(won||outcome==='special')?(stake/MIN_UNIT)*pay:0;
  const balance=session.balance-stake+payout;
  if(!Number.isSafeInteger(balance))throw new Error('残高が記録可能な上限を超えています');
  const leg={raceId,pair,stake,top3:[...input.top3].map(Number),won,outcome,payoutPer100:refunded?100:(won||outcome==='special')?pay:0,payout,balance};
  const legs=[...session.legs,leg];
  const stages=legs.filter(leg=>leg.outcome!=='refunded').length;
  const status=refunded?'active':!won?'failed':stages>=session.maxLegs?'complete':'active';
  return {...session,legs,balance,status};
}
/** @param {Session} session */
export function cashOut(session){
  if(session.status!=='active') throw new Error('継続中のセッションではありません');
  return {...session,status:'cashed_out'};
}
/** @param {Session} session */
export function undoLast(session){
  if(!session.legs.length) return session;
  const legs=session.legs.slice(0,-1);
  return {...session,legs,balance:legs.length?legs.at(-1).balance:session.seed,status:'active'};
}
export function sessionProfit(session){return session.balance-session.seed;}
export function parseCSV(text){
  const rows=[];let row=[],cell='',q=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='"'){if(q&&text[i+1]==='"'){cell+='"';i++;}else q=!q;}
    else if(ch===','&&!q){row.push(cell.trim());cell='';}
    else if((ch==='\n'||ch==='\r')&&!q){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell='';}
    else cell+=ch;
  }
  if(q) throw new Error('CSVの引用符が閉じられていません');
  row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  if(!rows.length)return [];
  const header=rows.shift().map((x,i)=>i===0?x.replace(/^\uFEFF/,''):x);
  return rows.map(values=>Object.fromEntries(header.map((key,i)=>[key,values[i]??''])));
}
export function racesFromCSV(content){
  const groups=new Map();
  for(const line of parseCSV(content)){
    const id=String(line.race_id||'').trim();if(!id)throw new Error('race_id列が必要です');
    if(!groups.has(id))groups.set(id,{id,date:line.date,venue:line.venue,raceNo:line.race_no,oddsCapturedAt:line.odds_captured_at,entries:[],top3:null,deadline:line.deadline,settledAt:line.settled_at,oddsObservedAt:line.odds_observed_at,modelId:line.model_id,trainingEnd:line.training_end,predictedAt:line.predicted_at,modelSource:line.model_source});
    const race=groups.get(id);
    if(line.a||line.b||line.min_odds||line.max_odds)race.entries.push(line);
    if(line.result_1&&line.result_2&&line.result_3)race.top3=[line.result_1,line.result_2,line.result_3].map(Number);
  }
  return [...groups.values()].map(normalizeRace);
}
export function timestamp(value){
  return typeof value==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)?Date.parse(value):NaN;
}
export function independentBefore(race,deadline){
  const predicted=timestamp(race.predictedAt),trained=timestamp(race.trainingEnd);
  return race.modelSource==='independent'&&!!race.modelId&&trained<=predicted&&predicted<timestamp(deadline);
}
export function historicalEligibility(race){
  const close=timestamp(race.deadline),observed=timestamp(race.oddsObservedAt),saved=timestamp(race.oddsCapturedAt);
  return independentBefore(race,race.deadline)&&observed<=saved&&saved<close&&close<timestamp(race.settledAt)&&!!race.top3;
}
export function backtestRaces(races,{seed=1000,maxLegs=3,minEdge=1.08,minOdds=1}={}){
  const sorted=[...races].sort((a,b)=>(timestamp(a.deadline)||0)-(timestamp(b.deadline)||0)||a.id.localeCompare(b.id));
  let session=startSession(seed,maxLegs),availableAt=-Infinity;
  let stakeTotal=0,payoutTotal=0,missing=0;
  const decisions=[],sessions=[];
  for(const race of sorted){
    let reason='見送り';
    const eligible=historicalEligibility(race)&&race.entries.length>0&&race.entries.every(e=>e.modelProbability!==null);
    const candidate=eligible?sortedCandidates(race,minEdge).find(e=>e.edgeLow>=minEdge&&e.minOdds>=minOdds):null;
    if(!eligible){missing++;reason='判定不能';}
    else if(candidate&&timestamp(race.oddsCapturedAt)<=availableAt){reason='前段の払戻未確定';}
    else if(candidate){
      const hit=wideHit(candidate.pair,race.top3);
      if(hit&&!(Number.isSafeInteger(candidate.payoutPer100)&&candidate.payoutPer100>=100)){
        missing++;reason='確定払戻不足';
      }else{
        const stake=toYenUnit(session.balance);
        session=settleLeg(session,{raceId:race.id,pair:candidate.pair,stake,top3:race.top3,payoutPer100:candidate.payoutPer100});
        const leg=session.legs.at(-1);
        availableAt=timestamp(race.settledAt);
        stakeTotal+=stake;payoutTotal+=leg.payout;
        decisions.push({raceId:race.id,date:race.date,pair:leg.pair,stage:session.legs.length,session:sessions.length+1,stake,payout:leg.payout,profit:leg.payout-stake,status:session.status});
        if(session.status!=='active'){sessions.push(session);session=startSession(seed,maxLegs);}
        continue;
      }
    }
    decisions.push({raceId:race.id,date:race.date,status:reason});
  }
  if(session.legs.length)sessions.push(session);
  const selectedRaces=decisions.filter(d=>d.stake).length;
  const skipped=sorted.length-selectedRaces;
  return {selectedRaces,skipped,missing,sessions,stakeTotal,payoutTotal,decisions,
    roi:stakeTotal?payoutTotal/stakeTotal:null};
}
