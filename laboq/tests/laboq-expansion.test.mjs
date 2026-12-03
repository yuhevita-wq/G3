import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';
import{LABOQ_RESEARCH_VIEWS,researchViewFromEvidence,expandSingleResearchTicket,researchViewSelectionKey,researchViewSnapshot}from'../lib/laboq-research-views.ts';
import{researchReferenceFromEvidence,researchSelectionKey}from'../lib/laboq-research.ts';import{expandReference,mergeReference}from'../lib/reference-tickets.ts';
const{cases}=JSON.parse(fs.readFileSync(new URL('./fixtures/laboq-research.json',import.meta.url))),expanded=JSON.parse(fs.readFileSync(new URL('./fixtures/laboq-expansion.json',import.meta.url))).cases,keys=ts=>ts.map(t=>t.join('-')).sort();
for(const r of cases)for(const v of LABOQ_RESEARCH_VIEWS)test(`independent expanded fixture ${r.id} / ${v.id}`,()=>{
 const before=JSON.stringify(r),out=researchViewFromEvidence(r.axes,r.entries,r.lines,v.id);assert.deepEqual(keys(out.tickets),expanded.find(x=>x.id===r.id).expanded[v.id].slice().sort());assert.deepEqual(mergeReference(out.reference.patterns),out.tickets);
 for(const p of out.reference.patterns)assert.deepEqual(expandReference(p.fields),p.tickets);
 for(const c of out.children){const old=new Set(c.base.tickets.map(t=>t.join('-'))),pool=new Set(c.base.research.sourceTickets.map(t=>t.join('-')));for(const t of c.base.tickets)assert(keys(c.tickets).includes(t.join('-')));for(const t of c.added){assert(!old.has(t.join('-')));assert(pool.has(t.join('-')));assert(t.includes(c.seed[0])&&t.includes(c.seed[2]));}if(c.base.tickets.length!==1)assert.deepEqual(c.tickets,c.base.tickets);}
 if(v.id==='all'){assert.equal(out.children.length,3);assert.deepEqual(out.tickets,mergeReference(out.children.map(c=>({tickets:c.tickets}))));assert.equal(out.componentPoints,out.children.reduce((n,c)=>n+c.tickets.length,0));assert.deepEqual(out.axisSources.length,['①','②']);}else assert.deepEqual(out.children.map(c=>c.id),[v.id]);
 for(const t of out.tickets){const sources=out.ticketSources[t.join('-')];assert(sources.length);assert.equal(new Set(sources.map(s=>s.configId)).size,sources.length);for(const s of sources)assert(out.children.find(c=>c.id===s.configId).tickets.some(x=>x.join('-')===t.join('-')));}
 assert.equal(JSON.stringify(r),before);
});
test('expansion has no point cap and cannot invent unsupported tickets',()=>{
 const r=cases[0],base=researchReferenceFromEvidence(r.axes,r.entries,r.lines,'divisions'),seed=[1,2,3],source=[2,4,5,6,7].flatMap(c=>[[1,c,3],[3,c,1],[c,1,3],[c,3,1]]),b={...base,tickets:[seed],research:{...base.research,sourceTickets:source}};
 const out=expandSingleResearchTicket(b);assert.equal(out.tickets.length,20);assert.equal(out.added.length,19);
 const unsupported=expandSingleResearchTicket({...b,research:{...b.research,sourceTickets:[seed]}});assert.deepEqual(unsupported.tickets,[seed]);assert.equal(unsupported.expanded,false);
});
test('four views, original strategy and unit have disjoint accounting identities',()=>{
 assert.equal(new Set(LABOQ_RESEARCH_VIEWS.map(v=>researchViewSelectionKey(v.id,'100'))).size,4);
 for(const v of LABOQ_RESEARCH_VIEWS){assert.notEqual(researchViewSelectionKey(v.id,'100'),researchViewSelectionKey(v.id,'300'));if(v.id!=='all')assert.notEqual(researchViewSelectionKey(v.id,'100'),researchSelectionKey(v.id,'100'));}
});
test('All pays a shared winning combination once and prices the deduplicated union',()=>{
 const r=cases.find(r=>r.n===7),out=researchViewFromEvidence(r.axes,r.entries,r.lines,'all'),win=Object.keys(out.ticketSources).find(k=>out.ticketSources[k].length>1);assert(win);const first=win.split('-').map(Number),order=[...first,...r.entries.map(e=>e.car).filter(c=>!first.includes(c))],race={id:r.id,date:r.date,track:'検証場',type:'A級予選',grade:'F2',no:1,day:1,entries:r.entries,lines:r.lines},market={raceId:r.id,entries:r.entries,odds:Object.fromEntries(out.tickets.map(t=>[t.join('-'),130])),status:'available',confirmed:true,fetchedAt:'2026-07-01T00:00:00Z'},raceResult={raceId:r.id,status:'confirmed',finishes:order.map((car,i)=>({car,name:r.entries.find(e=>e.car===car).name,rank:i+1,status:String(i+1)})),trifecta:[{combination:win,yen:1000}],source:'test',fetchedAt:market.fetchedAt};
 const s=researchViewSnapshot({raceId:r.id,start:'2025-01-01',entries:r.entries,tickets:out.tickets,market,raceResult,sClass:{race,model:out.version,standard:false}},'all','100');assert.equal(s.settlement.payout,1000);assert.equal(s.settlement.stake,out.tickets.length*100);assert.equal(s.settlement.net,1000-out.tickets.length*100);assert(Math.abs(s.synthetic-130/out.tickets.length)<1e-10);
});
