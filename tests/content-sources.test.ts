import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseThreadsItems,parseSheetCsv,rankCandidates,type Candidate} from '../src/lib/content/sources.ts';
import {normalize} from '../src/lib/content/text.ts';
const items=JSON.parse(readFileSync(new URL('./fixtures/threads-actor-items.synthesised.json',import.meta.url),'utf8'));
const csv=readFileSync(new URL('./fixtures/adjacent-topics.csv',import.meta.url),'utf8');
const now=new Date('2026-12-01T12:00:00Z');
test('parseThreadsItems keeps real fields only',()=>{
 const c=parseThreadsItems(items,'fallback',now);
 assert.deepEqual(c.map(x=>x.url.split('/').pop()),['C1001','C1002','C1007','C1008']);
 for(const x of c){assert.ok(x.text&&x.url&&x.author);assert.equal(x.origin,'threads_search')}
 assert.ok(c.every(x=>Object.values(x.metrics).every(Number.isFinite)));
 assert.equal(c[0].query,'ugc creator rates');
 assert.deepEqual(c[0].metrics,{likes:214,replies:31,reposts:12,quotes:4,shares:9});
 assert.equal('shares' in c[1].metrics,false);
 assert.equal(c[0].postedAt,'2026-11-17T19:15:18.000Z');
});
test('parseThreadsItems drops future dates and uses the passed query as fallback',()=>{
 const c=parseThreadsItems([{text:'x y z',author_username:'a',url:'u',published_at:'2027-01-01T00:00:00Z',status:'ok'},{text:'ok',author_username:'a',url:'u2',published_at:'2026-11-30T00:00:00Z',status:'ok'}],'q1',now);
 assert.equal(c.length,1);assert.equal(c[0].query,'q1');assert.deepEqual(c[0].metrics,{});
});
test('parseSheetCsv reads the variant column and skips empty rows',()=>{
 const c=parseSheetCsv(csv);
 assert.equal(c.length,3);
 assert.ok(c.every(x=>x.origin==='sheet'&&x.text.length>0));
 assert.equal(c[0].text,'Brands pay late, every time.');
 assert.equal(c[0].url,'https://www.threads.net/@a/post/X1');
 assert.equal(c[1].text,'Line one\nline two changed');
 assert.equal(c[2].url,'sheet:'+createHash('sha1').update(normalize('Phones are plenty')).digest('hex'));
 assert.equal(c[2].author,'');
});
const mk=(url:string,days:number|null,m:Record<string,number>):Candidate=>({origin:'threads_search',query:'q',author:'a',url,text:url,metrics:m,postedAt:days==null?null:new Date(now.getTime()-days*864e5).toISOString()});
test('rankCandidates prefers 7–30 days',()=>{
 const r=rankCandidates([mk('old60',60,{likes:900}),mk('mid10',10,{likes:1}),mk('new2',2,{likes:50}),mk('nodate',null,{likes:9999})],now);
 assert.deepEqual(r.map(x=>x.url),['mid10','new2','old60','nodate']);
});
test('rankCandidates scores by likes+2replies+3reposts then newer',()=>{
 const r=rankCandidates([mk('a',10,{likes:10}),mk('b',12,{reposts:4}),mk('c',9,{likes:12}),mk('d',20,{replies:6})],now);
 assert.deepEqual(r.map(x=>x.url),['c','b','d','a']);
});
