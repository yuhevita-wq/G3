import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseEntries} from '../lib/bank.ts';
import {parseRaceOdds,sameOddsRoster,shouldRefreshOdds} from '../lib/race-odds.ts';
const html=fs.readFileSync(new URL('./fixtures/utsunomiya-20261101-r11.html',import.meta.url),'utf8');
const race={id:'2420261030030011',date:'2026-11-01',track:'宇都宮競輪',no:11};
const entries=parseEntries(html,race.id),source='https://keirin.kdreams.jp/utsunomiya/racedetail/2420261030030011/?pageType=odds&kakeshikiType=3rentan';
const parse=(text=html,es=entries)=>parseRaceOdds(text,race,es,source,'2026-11-01T19:43:00+09:00');
test('published 7-rider table is complete and distinguishes ordered second and third',()=>{
 const m=parse();assert.equal(m.status,'available');assert.equal(m.expected,210);assert.equal(Object.keys(m.odds).length,210);
 assert.equal(m.odds['1-2-3'],78.4);assert.equal(m.odds['1-3-2'],76.4);
 assert.equal(m.observedAt,'2026-11-01T19:42:00+09:00');assert.equal(m.fetchedAt,'2026-11-01T19:43:00+09:00');assert.equal(m.source,source);
 assert.equal(m.confirmed,false);assert.ok(Object.keys(m.odds).every(k=>new Set(k.split('-')).size===3));
});
test('confirmed requires the explicit public label; the race being old is insufficient',()=>{
 assert.equal(parse().confirmed,false);
 const final=html.replace('<h4 class="title">','<h4 class="title"><span class="icon_confirmed">確定オッズ</span>');
 assert.equal(parse(final).confirmed,true);
});
test('wrong race, 1R versus 11R, and canonical ID mismatches are rejected',()=>{
 assert.throws(()=>parseRaceOdds(html,{...race,no:1},entries,source),/一致/);
 assert.throws(()=>parseRaceOdds(html,{...race,track:'取手競輪'},entries,source),/一致/);
 assert.throws(()=>parseRaceOdds(html,{...race,id:'2420261030030012'},entries,source),/レースID/);
});
test('unpublished and missing odds are absent values rather than zero or payout guesses',()=>{
 const unpublished=html.replace('id="JS_ODDSCONTENTS_3rentan"','id="unpublished"');
 const m=parse(unpublished);assert.equal(m.status,'unavailable');assert.deepEqual(m.odds,{});assert.equal(m.expected,210);
 const partial=parse(html.replace('<td>78.4</td>','<td>---</td>'));
 assert.equal(partial.status,'partial');assert.equal(partial.odds['1-2-3'],undefined);assert.equal(Object.keys(partial.odds).length,209);
});
test('valid 1.0 odds survive while withdrawn-rider prices and invalid tuples do not',()=>{
 assert.equal(parse(html.replace('<td>78.4</td>','<td>1.0</td>')).odds['1-2-3'],1);
 const m=parse(html,entries.map(e=>({...e,absent:e.car===7})));
 assert.equal(m.expected,120);assert.equal(m.status,'available');assert.ok(Object.keys(m.odds).every(k=>!k.split('-').includes('7')));
});
test('race changes and roster changes cannot reuse another race market',()=>{
 const m=parse();assert.ok(sameOddsRoster(m,race.id,entries));assert.equal(sameOddsRoster(m,'2420261030030001',entries),false);
 assert.equal(sameOddsRoster(m,race.id,entries.slice(1)),false);assert.equal(sameOddsRoster(null,race.id,entries),false);
 assert.ok(sameOddsRoster(m,race.id,[...entries].reverse()));
});
test('refresh stops for confirmed prices, closed sales and historical days',()=>{
 const m=parse(),now=Date.parse('2026-11-01T19:43:00+09:00');
 assert.ok(shouldRefreshOdds(m,race.date,now));assert.equal(shouldRefreshOdds({...m,confirmed:true},race.date,now),false);
 assert.equal(shouldRefreshOdds(m,race.date,Date.parse('2026-11-01T20:10:00+09:00')),false);
 assert.equal(shouldRefreshOdds({...m,deadline:null},race.date,Date.parse('2026-11-02T00:00:00+09:00')),false);
});
