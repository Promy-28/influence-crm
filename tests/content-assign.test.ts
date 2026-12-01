import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assign} from '../src/lib/content/assign.ts';
import type {HistoryPost,Slot} from '../src/lib/content/assign.ts';
import type {Candidate} from '../src/lib/content/sources.ts';
import type {Draft} from '../src/lib/content/writer.ts';
const TEXTS=['What do you think about alpha pricing models for new creators','Budget for samples decides who gets a second brief','Negotiating usage rights without sounding pushy at all','Editing workflow tools that save an hour every single day','Posting cadence worth keeping when the views drop off'];
const cand=(i:number,author=`a${i}`):Candidate=>({origin:'threads_search',query:'q',author,postedAt:null,url:`https://x/${i}`,text:`src ${i}`,metrics:{}});
const draft=(i:number,text=TEXTS[i-1]):Draft=>({sourceUrl:`https://x/${i}`,text,form:'observation'});
const slot=(n:number):Slot=>({accountId:`acc${n}`,handle:`h${n}`});
const DAY='2026-12-02';
test('batch texts are unique',()=>{
 const r=assign(DAY,[slot(1),slot(2)],[draft(1),draft(2,TEXTS[0]+'!'),draft(3)],[1,2,3].map(i=>cand(i)),[]);
 assert.deepEqual(r.assigned.map(a=>a.draft.sourceUrl),['https://x/1','https://x/3']);
});
test('source within 90 days is not reused',()=>{
 const h:HistoryPost[]=[{accountId:'other',day:'2026-10-15',text:'unrelated old words here',sourceUrl:'https://x/1'}];
 const r=assign(DAY,[slot(1)],[draft(1),draft(2)],[1,2].map(i=>cand(i)),h);
 assert.equal(r.assigned[0].draft.sourceUrl,'https://x/2');
});
test('post exactly 90 days ago no longer blocks its source',()=>{
 const h:HistoryPost[]=[{accountId:'other',day:'2026-09-03',text:'unrelated old words here',sourceUrl:'https://x/1'}];
 const r=assign(DAY,[slot(1)],[draft(1),draft(2)],[1,2].map(i=>cand(i)),h);
 assert.equal(r.assigned[0].draft.sourceUrl,'https://x/1');
});
test('two per author max',()=>{
 const cands=[cand(1,'same'),cand(2,'same'),cand(3,'same'),cand(4)];
 const r=assign(DAY,[slot(1),slot(2),slot(3),slot(4)],[draft(1),draft(2),draft(3),draft(4)],cands,[]);
 assert.deepEqual(r.assigned.map(a=>a.draft.sourceUrl),['https://x/1','https://x/2','https://x/4']);
 assert.equal(r.skipped.length,1);
});
test("account's 30-day idea is not repeated",()=>{
 const h:HistoryPost[]=[{accountId:'acc1',day:'2026-11-20',text:TEXTS[0],sourceUrl:null}];
 const r=assign(DAY,[slot(1),slot(2)],[draft(1),draft(2)],[1,2].map(i=>cand(i)),h);
 assert.equal(r.assigned.find(a=>a.slot.accountId==='acc1')?.draft.sourceUrl,'https://x/2');
 assert.equal(r.assigned.find(a=>a.slot.accountId==='acc2')?.draft.sourceUrl,'https://x/1');
});
test('exact old text is never reused even after 30 days',()=>{
 const h:HistoryPost[]=[{accountId:'acc1',day:'2026-06-01',text:TEXTS[0],sourceUrl:null}];
 const r=assign(DAY,[slot(1)],[draft(1),draft(2)],[1,2].map(i=>cand(i)),h);
 assert.equal(r.assigned[0].draft.sourceUrl,'https://x/2');
});
test('fewer drafts than slots skips the rest',()=>{
 const r=assign(DAY,[slot(1),slot(2),slot(3)],[draft(1),draft(2)],[1,2].map(i=>cand(i)),[]);
 assert.equal(r.assigned.length,2);
 assert.deepEqual(r.skipped,[{slot:slot(3),reason:'not enough unique material'}]);
});
test('draft with unknown source is dropped',()=>{
 const r=assign(DAY,[slot(1)],[{...draft(1),sourceUrl:'https://x/nope'}],[cand(1)],[]);
 assert.equal(r.assigned.length,0);assert.equal(r.skipped.length,1);
});
