// node --experimental-strip-types scripts/verify-conditional-removal.mjs observed.jsonl.gz
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import readline from 'node:readline';
import {integrateIndependentEvidence} from '../lib/independent-reference.ts';
import {mergeReference,expandReference} from '../lib/reference-tickets.ts';
import {selectReferenceScenarios} from '../lib/reference-scenarios.ts';

const source=process.argv[2];if(!source)throw Error('保存済み observed.jsonl.gz のパスを指定してください');
const hash=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex');
assert.equal(hash,'ee50e86e23beb33518267ab60396c6ffdddb5410b93d8b320a442c41e8f1eb4c');
const keys=ts=>ts.map(t=>t.join('-')).sort();
let checked=0;const fields={};
for await(const line of readline.createInterface({input:fs.createReadStream(source).pipe(zlib.createGunzip()),crlfDelay:Infinity})){
 const raw=JSON.parse(line),entries=raw.entries;
 const axes=Object.entries(raw.axes).map(([id,values])=>({id,name:id,rows:values.map(([car,starts,first,second,third,mark])=>({entry:entries.find(e=>e.car===car),starts,first,second,third,mark,available:starts>0&&!entries.find(e=>e.car===car).absent}))}));
 const conditions=[{id:'none',label:'限定なし',axes}],before=JSON.stringify(conditions);
 const result=integrateIndependentEvidence(conditions,entries,raw.lines,'none','all');
 assert.equal(JSON.stringify(conditions),before,`${raw.raceId}/marks`);
 assert.deepEqual(keys(result.tickets),raw.tickets.slice().sort(),`${raw.raceId}/primary`);
 assert.deepEqual(keys(result.allTickets),raw.allTickets.slice().sort(),`${raw.raceId}/all`);
 assert.deepEqual(selectReferenceScenarios(result.reference.patterns,[]).tickets,result.tickets);
 assert.deepEqual(selectReferenceScenarios(result.reference.patterns,result.scenarios.additionalIds).tickets,result.allTickets);
 assert.deepEqual(result.allTickets,mergeReference(result.reference.patterns));
 assert.ok(result.reference.patterns.every(p=>!p.id.startsWith('conditional-')));
 assert.equal('conditionalMarks' in result,false);
 for(const p of [...result.reference.patterns,...result.top3Support.patterns])assert.deepEqual(p.tickets,expandReference(p.fields));
 fields[raw.active.length]=(fields[raw.active.length]??0)+1;checked++;
 if(checked%5000===0)console.log(JSON.stringify({checked}));
}
assert.equal(checked,20645);
console.log(JSON.stringify({status:'PASS',checked,fields,sourceSha256:hash,originalPrimaryAndOptionalUnionRestored:true,defaultSelectionMatched:true,marksUnchanged:true,withdrawnShapesAbsent:true}));
