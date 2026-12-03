// Verify published lineup pages against the archived roster. --apply writes
// only verified line/role fields; result columns are asserted unchanged.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {parseEntries,clean} from '../lib/bank.ts';import {parseLines} from '../lib/race-details.ts';
const out=path.resolve(process.argv[2]),apply=process.argv.includes('--apply');
const requested=JSON.parse(fs.readFileSync(out+'/line-missing.json'));
const plans=[...JSON.parse(fs.readFileSync(out+'/line-card-plan.json')),...JSON.parse(fs.readFileSync(out+'/line-card-extra-plan.json'))];
const catalog=JSON.parse(fs.readFileSync('public/data/catalog.json')),lookup=new Map(catalog.riders.map(r=>[r.rider_key,r.id])),cache=new Map();
const history=id=>{if(!cache.has(id))cache.set(id,JSON.parse(fs.readFileSync(`public/data/riders/${id}.json`)));return cache.get(id);};
const audit={requested:requested.length,sourceMissing:[],unpublished:[],rosterMismatch:[],identityMismatch:[],roleConflict:[],repairs:[],beforeRoleFields:[]};
for(const race of requested){
 const file=out+'/line-sources/'+race.id+'.html',plan=plans.find(p=>p.raceId===race.id);
 if(!fs.existsSync(file)||!plan){audit.sourceMissing.push(race.id);continue;}
 const html=fs.readFileSync(file,'utf8'),title=clean(html.match(/<title>([\s\S]*?)<\/title>/)?.[1]??'');
 const canonical=html.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i)?.[1];
 if(!title.includes(race.track)||!new RegExp(`(?:^|[^0-9])${race.no}R(?:[^0-9]|$)`).test(title)||canonical&&!canonical.includes(`/racedetail/${race.id}/`)){audit.identityMismatch.push(race.id);continue;}
 const parsed=parseEntries(html,race.id),roster=xs=>xs.map(e=>`${e.car}:${e.key}`).sort().join(';');
 if(roster(parsed)!==roster(race.entries)){audit.rosterMismatch.push({raceId:race.id,archive:roster(race.entries),public:roster(parsed)});continue;}
 const lines=parseLines(html,parsed);if(!lines){audit.unpublished.push(race.id);continue;}
 const cards=race.entries.filter(e=>!e.absent).map(e=>({...e,id:e.id??lookup.get(e.key)}));let conflict=false;
 for(const e of cards){
  const line=lines.find(l=>l.includes(e.car)),pos=line.indexOf(e.car)+1,role=line.length===1?'solo':pos===1?'lead':pos===2?'second':'tail';
  const h=history(e.id).find(h=>h[11]===race.id);assert.ok(h,race.id+' missing exact history');
  if(h[12]&&h[12]!==role||h[13]&&h[13]!==pos||h[14]&&h[14]!==line.length){audit.roleConflict.push({raceId:race.id,car:e.car,stored:h.slice(12,15),public:[role,pos,line.length]});conflict=true;}
 }
 if(conflict)continue;
 audit.repairs.push({raceId:race.id,date:race.date,track:race.track,lines,source:plan.url});
 if(apply)for(const e of cards){
  const line=lines.find(l=>l.includes(e.car)),pos=line.indexOf(e.car),members=line.map(car=>cards.find(x=>x.car===car).id),h=history(e.id).find(h=>h[11]===race.id),before=JSON.stringify(h.slice(0,12));
  audit.beforeRoleFields.push({riderId:e.id,raceId:race.id,fields:h.slice(12,17)});
  h.splice(12,5,line.length===1?'solo':pos===0?'lead':pos===1?'second':'tail',pos+1,line.length,pos?members[pos-1]:null,members);
  assert.equal(JSON.stringify(h.slice(0,12)),before,'result or identity changed');
 }
}
if(apply){
 const byId=new Map(audit.repairs.map(r=>[r.raceId,r]));
 for(const filename of fs.readdirSync('public/data/days')){
  if(filename>='2026-03-01.json')continue;const p='public/data/days/'+filename,races=JSON.parse(fs.readFileSync(p));let changed=false;
  for(const race of races){const fix=byId.get(race.id);if(fix){assert.ok(!race.lines?.length);race.lines=fix.lines;race.url=fix.source;changed=true;}}
  if(changed)fs.writeFileSync(p,JSON.stringify(races));
 }
 const affected=new Set(audit.beforeRoleFields.map(r=>r.riderId));for(const id of affected)fs.writeFileSync(`public/data/riders/${id}.json`,JSON.stringify(cache.get(id)));
 fs.writeFileSync('public/data/line-corrections.json',JSON.stringify({description:'公開並び予想をレースID・全選手と照合。着順は変更しない。',corrections:audit.repairs}));
}
fs.writeFileSync(out+(apply?'/line-repairs-applied.json':'/line-repairs-preview.json'),JSON.stringify(audit,null,2));
console.log(JSON.stringify(Object.fromEntries(Object.entries(audit).map(([k,v])=>[k,Array.isArray(v)?v.length:v]))));
