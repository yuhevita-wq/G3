// Final step after export_bank.py and enrich_context.py. The versioned
// correction manifests contain public-source identities, never result fixes.
import fs from 'node:fs';import assert from 'node:assert/strict';
const root='public/data',grades=JSON.parse(fs.readFileSync(root+'/grade-corrections.json')).corrections,lines=JSON.parse(fs.readFileSync(root+'/line-corrections.json')).corrections;
const gradeMap=new Map(grades.map(g=>[g.raceId,g])),lineMap=new Map(lines.map(l=>[l.raceId,l])),cards=new Map(),dayFiles=[];
for(const filename of fs.readdirSync(root+'/days')){
 const races=JSON.parse(fs.readFileSync(root+'/days/'+filename));let changed=false;
 for(const race of races){
  if(gradeMap.has(race.id)){const fix=gradeMap.get(race.id);assert.ok(!race.grade||race.grade===fix.newGrade);if(race.grade!==fix.newGrade){race.grade=fix.newGrade;changed=true;}}
  if(lineMap.has(race.id)){const fix=lineMap.get(race.id),active=race.entries.filter(e=>!e.absent).map(e=>e.car).sort((a,b)=>a-b);assert.deepEqual(fix.lines.flat().sort((a,b)=>a-b),active);cards.set(race.id,race);if(JSON.stringify(race.lines)!==JSON.stringify(fix.lines)||race.url!==fix.source){race.lines=fix.lines;race.url=fix.source;changed=true;}}
 }
 if(changed)dayFiles.push([root+'/days/'+filename,races]);
}
const riderFiles=[];let matched=0;
for(const filename of fs.readdirSync(root+'/riders')){
 const rows=JSON.parse(fs.readFileSync(root+'/riders/'+filename));let changed=false;
 for(const row of rows){
  assert.ok(row.length>=18,'Run history enrichment before applying line corrections');
  const grade=gradeMap.get(row[11]);if(grade){assert.ok(!row[4]||row[4]===grade.newGrade);if(row[4]!==grade.newGrade){row[4]=grade.newGrade;changed=true;}}
  const fix=lineMap.get(row[11]);if(!fix)continue;
  const card=cards.get(row[11]),entry=card.entries.find(e=>String(e.id)===filename.replace('.json',''));if(!entry||entry.absent)continue;
  const line=fix.lines.find(l=>l.includes(entry.car)),pos=line.indexOf(entry.car),members=line.map(car=>card.entries.find(e=>e.car===car).id);
  const next=[line.length===1?'solo':pos===0?'lead':pos===1?'second':'tail',pos+1,line.length,pos?members[pos-1]:null,members];
  if(JSON.stringify(row.slice(12,17))!==JSON.stringify(next)){row.splice(12,5,...next);changed=true;}matched++;
 }
 if(changed)riderFiles.push([root+'/riders/'+filename,rows]);
}
// All identity and schema checks complete before any writes.
for(const [file,data] of [...dayFiles,...riderFiles])fs.writeFileSync(file,JSON.stringify(data));
console.log(JSON.stringify({dayFiles:dayFiles.length,riderFiles:riderFiles.length,matchedLineRows:matched}));
