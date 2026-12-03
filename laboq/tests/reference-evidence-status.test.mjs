import test from 'node:test';import assert from 'node:assert/strict';
import {referenceEvidenceStatus} from '../lib/reference-evidence-status.ts';
test('sample facts separate missing evidence and unmarked riders, and exclude absent riders',()=>{
 const entries=[{car:1},{car:2},{car:3},{car:4,absent:true}];
 const axis={id:'track',name:'同バンク',rows:entries.map((entry,i)=>({entry,starts:[3,80,0,200][i],available:i!==2,mark:['◎','—','—','○'][i]}))};
 const status=referenceEvidenceStatus([axis],entries,false);
 assert.deepEqual(status,{field:3,lineReady:false,axes:[{id:'track',name:'同バンク',known:2,missing:[3],marked:1,minimumStarts:3,maximumStarts:3}]});
 assert.equal('score' in status,false);
});
test('empty evidence stays unknown, without an invented zero confidence score',()=>{
 const status=referenceEvidenceStatus([{id:'role',name:'同役割',rows:[]}],[{car:1}],true);
 assert.equal(status.axes[0].minimumStarts,null);assert.equal(status.axes[0].maximumStarts,null);assert.deepEqual(status.axes[0].missing,[1]);
});
