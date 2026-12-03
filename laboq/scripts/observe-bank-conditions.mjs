// Run with Node >= 24: node --experimental-strip-types scripts/observe-bank-conditions.mjs
// Descriptive coverage only. Each day is observed before adding any of its results.
import fs from 'node:fs';import path from 'node:path';
import {bankConditionAt,compareBanks,geometryDifference,geometryFor} from '../lib/bank-condition-comparison.ts';
import {BANK_GEOMETRIES} from '../lib/bank-condition-data.ts';
const root=path.resolve('public/data'),catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'))),byDay=new Map(),histories=new Map();
for(const rider of catalog.riders){
 const history=JSON.parse(fs.readFileSync(path.join(root,'riders',`${rider.id}.json`)));histories.set(rider.id,history);
 for(const row of history){const list=byDay.get(row[0])??[];list.push({rider,row});byDay.set(row[0],list);}
}
const prior=new Map();let observed=0,zeroSameBank=0,zeroSameBankWithOther=0,withBothBanks=0,oneBankOnly=0;
const byTrack={};
for(const [date,events] of [...byDay].sort((a,b)=>a[0].localeCompare(b[0]))){
 for(const {rider,row}of events){
  if(!row[6])continue;
  observed++;const counts=prior.get(rider.id)??new Map(),same=counts.get(row[1])??0,other=[...counts].some(([track,n])=>track!==row[1]&&n>0);
  const track=catalog.tracks[row[1]],t=byTrack[track]??={starts:0,zeroSameBank:0,zeroSameBankWithOther:0};t.starts++;
  if(same===0){zeroSameBank++;t.zeroSameBank++;if(other){zeroSameBankWithOther++;t.zeroSameBankWithOther++;}}
  else if(other)withBothBanks++;else oneBankOnly++;
 }
 for(const {rider,row}of events){if(!row[6])continue;const m=prior.get(rider.id)??new Map();m.set(row[1],(m.get(row[1])??0)+1);prior.set(rider.id,m);}
}
const exampleRequests=[['2025-11-30','広島競輪','熊本競輪'],['2026-10-31','名古屋競輪','岐阜競輪'],['2026-10-31','熊本競輪','広島競輪']];
const examples=[];
for(const [date,track,other]of exampleRequests){
 const day=JSON.parse(fs.readFileSync(path.join(root,'days',date+'.json'))),race=day.find(r=>r.track===track&&r.entries?.length);
 if(!race)continue;
 const inputs=race.entries.map(entry=>({entry,history:histories.get(entry.id)??[],matched:histories.has(entry.id)}));
 const rows=compareBanks(inputs,race,other,catalog.tracks,catalog.types,'2025-01-01');
 const d=geometryDifference(geometryFor(track),geometryFor(other));
 examples.push({raceId:race.id,date:race.date,track:race.track,comparison:other,publicGeometryDifference:d,rows:rows.map(r=>({car:r.entry.car,name:r.entry.name,current:r.currentStats,comparison:r.otherStats,currentDocumented:r.current.documented.starts,currentUnverified:r.current.unverified.starts,comparisonDocumented:r.other.documented.starts,comparisonUnverified:r.other.unverified.starts}))});
}
let equalTriples=0;
for(let i=0;i<BANK_GEOMETRIES.length;i++)for(let j=i+1;j<BANK_GEOMETRIES.length;j++){const a=BANK_GEOMETRIES[i],b=BANK_GEOMETRIES[j];if(a.straightM===b.straightM&&a.centerArcseconds===b.centerArcseconds&&a.straightArcseconds===b.straightArcseconds)equalTriples++;}
const result={createdOn:'2026-11-04',period:['2025-01-01','2026-10-31'],startsObserved:observed,zeroPriorSameBank:zeroSameBank,zeroPriorSameBankWithOtherBankHistory:zeroSameBankWithOther,priorSameBankAndOtherBank:withBothBanks,priorSameBankOnly:oneBankOnly,exactGeometryTriplePairs:equalTriples,byTrack,examples,method:'All saved actual starts; accumulate histories only after all races of each day. No grade/class filters in this coverage observation. All banks considered as separate references; no similarity threshold or merged bank score.'};
fs.mkdirSync('docs',{recursive:true});fs.writeFileSync('docs/bank-condition-observation-20261104.json',JSON.stringify(result,null,2)+'\n');
const p=n=>(100*n/observed).toFixed(1)+'%';
const md=['# バンク条件比較の仮実装・観測','',`対象：2025年1月〜2026年10月の全実出走 ${observed.toLocaleString()}走。各レースの前日までの履歴だけで計数。`,'',
'ユーザー指定：3項目の数値差を見て比較先のバンクを選択する。今回のバンクと比較先の成績を別々に表示する。',
'','|観測項目|実出走|割合|','|---|---:|---:|',
`|同バンクの過去出走が0|${zeroSameBank.toLocaleString()}|${p(zeroSameBank)}|`,
`|うち、別バンクには過去出走あり|${zeroSameBankWithOther.toLocaleString()}|${p(zeroSameBankWithOther)}|`,
`|同バンク・別バンクの両方に過去出走あり|${withBothBanks.toLocaleString()}|${p(withBothBanks)}|`,'',
`台帳41場で、3項目が全て完全一致するバンクの組は${equalTriples}組。`,'',
'この観測は参照できる履歴の範囲を数えたもの。別バンクの実績を借りる有効性、条件差と成績の因果関係、予測改善を示す結果ではない。',
'',
'当時仕様を確認できた実出走は広島・熊本の12,387走。残る311,004走は適用時点未確認のため、画面に内訳を表示し、確認済みだけに絞れるようにした。',
'',
'比較パネルではみなし直線・センター部カント・直線部カントの差を表示する。並べ替えはユーザーが選んだ1項目の差による。比較先はユーザーの選択であり、予測側へは接続していない。',
'','## 実データによる表示例',''];
for(const e of examples){md.push(`### ${e.date} ${e.track} / ${e.raceId.slice(-2)}R → 比較先 ${e.comparison}`,'','|選手|今回のバンク 出走 / 1・2・3着|比較先 出走 / 1・2・3着|比較先の時点未確認|','|---|---|---|---:|');for(const r of e.rows)md.push(`|${r.car} ${r.name}|${r.current.starts} / ${r.current.first}・${r.current.second}・${r.current.third}|${r.comparison.starts} / ${r.comparison.first}・${r.comparison.second}・${r.comparison.third}|${r.comparisonUnverified}|`);md.push('');}
fs.writeFileSync('docs/bank-condition-observation-20261104.md',md.join('\n')+'\n');
console.log(JSON.stringify({starts:observed,zeroSameBank,zeroSameBankWithOther,withBothBanks,equalTriples,examples:examples.map(e=>({raceId:e.raceId,track:e.track,comparison:e.comparison,entrants:e.rows.length}))}));
