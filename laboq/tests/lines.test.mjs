import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {parseEntries} from '../lib/bank.ts';import {parseLines} from '../lib/race-details.ts';
const fixture=fs.readFileSync(new URL('./fixtures/utsunomiya-20261101-r11.html',import.meta.url),'utf8');
const entries=parseEntries(fixture,'2420261030030011');
test('real published card preserves line membership and order',()=>{assert.deepEqual(parseLines(fixture,entries),[[7,1],[6,2],[3,5],[4]]);});
test('missing or incomplete line data is not invented',()=>{assert.equal(parseLines('',entries),null);assert.equal(parseLines(fixture,[...entries,{...entries[0],car:9}]),null);});
