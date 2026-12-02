import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pickQueries,QUERY_GROUPS,targetDay} from '../src/lib/content/rotation.ts';
test('targetDay uses New York',()=>{
 assert.equal(targetDay(new Date('2026-12-02T04:30:00Z')),'2026-12-01');
 assert.equal(targetDay(new Date('2026-12-02T05:30:00Z')),'2026-12-02');
});
test('six groups',()=>{
 assert.deepEqual(Object.keys(QUERY_GROUPS),['ugc','brand_deals','creator_life','platforms','adjacent','russian']);
});
test('pickQueries rotates and skips recent',()=>{
 const a=pickQueries('2026-12-01',[]),b=pickQueries('2026-12-02',[]);
 assert.equal(a.length,4);assert.notDeepEqual(a,b);
 assert.deepEqual(pickQueries('2026-12-01',[]),a);
 const recent=a.map(q=>({day:'2026-11-30',query:q}));
 assert.equal(pickQueries('2026-12-01',recent).some(q=>a.includes(q)),false);
});
test('pickQueries ignores old history and survives a fully recent group',()=>{
 const a=pickQueries('2026-12-01',[]);
 assert.deepEqual(pickQueries('2026-12-01',a.map(q=>({day:'2026-11-20',query:q}))),a);
 const ugc=QUERY_GROUPS.ugc.map(q=>({day:'2026-11-30',query:q}));
 const p=pickQueries('2026-12-01',ugc);
 assert.equal(p.length,4);assert.equal(new Set(p).size,4);
 assert.equal(p.some(q=>QUERY_GROUPS.ugc.includes(q)),false);
});
test('pickQueries falls back to recent only when nothing else is left',()=>{
 const all=Object.values(QUERY_GROUPS).flat().map(q=>({day:'2026-11-30',query:q}));
 assert.equal(pickQueries('2026-12-01',all).length,4);
});
