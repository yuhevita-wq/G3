import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {purchaseProfile} from '../lib/purchase-profile.ts';
import {judgePurchase,purchaseEvidenceDecision,PURCHASE_JUDGMENT_DATA as data} from '../lib/purchase-judgment.ts';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/kokura4-20261105.json',import.meta.url)));
const es=fixture.race.entries;const ax=['track','type','length','role'].map(id=>({id,name:id,rows:es.map((entry,i)=>({entry,mark:['◎','○','▲','△','—','—','—'][i],starts:50,first:8,second:6,third:4,available:true}))}));
test('profile measures agreement, same-line pair, support breadth and actual starts',()=>{
 const lines=[[1,2,3],[4,5],[6,7]],before=JSON.stringify(ax),p=purchaseProfile(ax,es,lines,[1,2]);
 assert.equal(p.agreement,'◎一致');assert.equal(p.connection,'同ラインのみ');assert.equal(p.breadth,'全候補に複数項目支持');assert.equal(p.sample,'最少30走以上');assert.equal(p.minimumStarts,50);assert.equal(JSON.stringify(ax),before);
 const changed=structuredClone(ax);changed[0].rows[0].starts=4;assert.equal(purchaseProfile(changed,es,lines,[1,2]).sample,'最少10走未満');assert.equal(purchaseProfile(ax,es,null,[1,2]).connection,'並び・印不足');
 const split=structuredClone(ax);split[0].rows[0].mark='—';split[0].rows[4].mark='◎';const s=purchaseProfile(split,es,lines,[1,2,5]);assert.equal(s.agreement,'◎2人に分散');assert.equal(s.breadth,'単項目支持の候補あり');
});
test('eligibility never backfills training races, changed ticket sets or loading cards',()=>{
 const base={race:fixture.race,axes:fixture.axes,entries:es,heads:[1,6,7],model:data.model,start:data.start,standard:true,points:10};
 for(const changes of [{standard:false},{start:'2026-01-01'},{model:'OTHER'},{pending:true},{points:0},{race:{...fixture.race,date:data.cutoff}}])assert.equal(judgePurchase({...base,...changes}).status,'unassessed');
});
test('purchase judgment cannot change prediction, marks, selected scenarios or result matching',()=>{
 const out=integrateIndependentEvidence([{id:'none',label:'限定なし',axes:fixture.axes}],es,fixture.race.lines),before=JSON.stringify(out);
 const base={race:fixture.race,axes:out.axes,entries:es,heads:out.reference.heads,model:out.version,start:data.start,standard:true,points:out.tickets.length};const a=judgePurchase(base);
 const race={...fixture.race,market:{'7-5-1':1},result:[7,5,1]};assert.deepEqual(judgePurchase({...base,race}),a);assert.equal(JSON.stringify(out),before);assert.ok(out.tickets.some(t=>t.join('-')==='7-5-1'));
});
test('bank affinity is absent and changing the track cannot change the observation decision',()=>{
 assert.equal('banks' in data,false);assert.equal('bankAssessment' in data,false);
 for(const [key,p] of Object.entries(data.profiles)){
  const expected=p.status==='good'?'candidate':p.status==='bad'?'skip':'hold';assert.equal(purchaseEvidenceDecision(key).status,expected);
 }
 const base={race:fixture.race,axes:fixture.axes,entries:es,heads:[1,6,7],model:data.model,start:data.start,standard:true,points:10};
 const before=judgePurchase(base);assert.equal(before.status,'unassessed');assert.equal('bank' in before,false);
 for(const track of ['宇都宮競輪','大宮競輪','UNKNOWN'])assert.deepEqual(judgePurchase({...base,race:{...fixture.race,track}}),before);
 assert.equal(data.assessment.candidate.races,107);assert.equal(data.assessment.candidate.cost,60400);assert.equal(data.assessment.candidate.returned,57900);
 assert.equal(data.assessment.candidate.races+data.assessment.skip.races+data.assessment.hold.races,data.assessmentBaseline.races);
});
