import fs from 'node:fs';import path from 'node:path';import readline from 'node:readline';import zlib from 'node:zlib';import {createHash} from 'node:crypto';
import {once} from 'node:events';import {finished} from 'node:stream/promises';
import {parseSevenMarkets,parseSevenResult,BET_KINDS} from '../../lib/seven-markets.ts';
import {parseEntries} from '../../lib/bank.ts';
const dir=path.resolve(process.argv[2]??'../laboq-v9');fs.mkdirSync(dir,{recursive:true});
const replay=path.resolve(process.argv[3]??'../integrated-12/data/replay.jsonl'),htmlDir=path.resolve(process.argv[4]??'../axis-audit/results'),payouts=JSON.parse(fs.readFileSync(path.join(dir,'payouts.json'))),odds=new Map();
for await(const line of readline.createInterface({input:fs.createReadStream('../profit-project/data/odds_2026.jsonl.gz').pipe(zlib.createGunzip()),crlfDelay:Infinity})){const o=JSON.parse(line);odds.set(o.race_id,o.odds);}
const sink=fs.createWriteStream(path.join(dir,'study.jsonl.gz')),out=zlib.createGzip();out.pipe(sink);const counts={races:0,html:0,htmlErrors:0,completeFive:0,completeSeven:0,payoutConflict:0,boards:{},payouts:{},months:{},preOffBooks:0},errors=[];
for await(const line of readline.createInterface({input:fs.createReadStream(replay),crlfDelay:Infinity})){
 const r=JSON.parse(line),source=path.join(htmlDir,r.id+'.html'),markets={},frameByCar={},result=payouts[r.id]??{};let book=null;
 const compressed=path.join(dir,'raw-pages',r.id+'.html.gz');
 if(fs.existsSync(source)||fs.existsSync(compressed)){try{const html=fs.existsSync(source)?fs.readFileSync(source,'utf8'):zlib.gunzipSync(fs.readFileSync(compressed)).toString();
  const identity=es=>es.map(e=>`${e.car}:${e.name.replace(/\s/g,'').normalize('NFKC')}:${!!e.absent}`).sort().join('|');if(identity(parseEntries(html,r.id))!==identity(r.entries))throw Error('Official roster differs from frozen racecard');
  const parsed=parseSevenMarkets(html,{...r,no:Number(r.id.slice(-2))},r.entries,'cached official final board; '+r.id,'2026-11-07T00:00:00Z');
  const actual=parseSevenResult(html,r.id,r.entries,'cached official result');for(const kind of BET_KINDS)if(actual.markets[kind].status==='confirmed'){const p=Object.fromEntries(actual.markets[kind].payouts.map(v=>[v.key,v.yen]));if(result[kind]?.status==='confirmed'&&JSON.stringify(Object.entries(result[kind].payouts).sort())!==JSON.stringify(Object.entries(p).sort())){counts.payoutConflict++;errors.push({id:r.id,kind,error:'CSV and official HTML payouts differ'});} }
  book=parsed;Object.assign(frameByCar,book.frameByCar);counts.html++;
 }catch(e){counts.htmlErrors++;errors.push({id:r.id,error:e.message});}}
 for(const kind of BET_KINDS){const m=book?.markets[kind];if(m&&Object.keys(m.quotes).length)markets[kind]={quotes:m.quotes,status:m.status,phase:m.phase,observedAt:m.observedAt,source:m.source};
  else if(kind==='trifecta'||kind==='trio'){const raw=odds.get(r.id)?.[kind==='trifecta'?'3連単':'3連複'];if(raw&&Object.keys(raw).length)markets[kind]={quotes:Object.fromEntries(Object.entries(raw).map(([k,v])=>[k.replaceAll('=','-'),{low:v,high:v}])),status:'available',phase:'final',observedAt:null,source:'Git blob f87f226e56dd20393217f2d5d70b04f42eca201d; final only'};}
  counts.boards[kind]=(counts.boards[kind]??0)+(!!markets[kind]);counts.payouts[kind]=(counts.payouts[kind]??0)+(result[kind]?.status==='confirmed');
 }
 const completeFive=BET_KINDS.slice(0,5).every(k=>markets[k]?.status==='available'&&markets[k]?.phase==='final'&&result[k]?.status==='confirmed'),completeSeven=BET_KINDS.every(k=>result[k]?.status==='not_offered'||markets[k]?.status==='available'&&markets[k]?.phase==='final'&&result[k]?.status==='confirmed');counts.completeFive+=completeFive;counts.completeSeven+=completeSeven;
 const axes=r.axes.filter(a=>['length','interval','field','meetingDay','divisions'].includes(a.id));if(axes.length!==5)throw Error('Five axes absent');
 const row={id:r.id,date:r.date,month:r.month,track:r.track,n:r.n,grade:r.grade,type:r.type,day:r.day,entries:r.entries,lines:r.lines,axes,win:r.win,payout:r.payout,markets,frameByCar,payouts:result,completeFive,completeSeven};
 if(!out.write(JSON.stringify(row)+'\n'))await once(out,'drain');counts.races++;counts.months[r.month]=(counts.months[r.month]??0)+1;
}out.end();await finished(sink);counts.inputSha256=createHash('sha256').update(fs.readFileSync(replay)).digest('hex');fs.writeFileSync(path.join(dir,'checks/data-coverage.json'),JSON.stringify(counts,null,2));fs.writeFileSync(path.join(dir,'checks/data-errors.json'),JSON.stringify(errors,null,2));console.log(JSON.stringify(counts,null,2));if(counts.payoutConflict)process.exitCode=1;
