import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advance,type Batch,type BatchDeps,type ContentPost} from '../src/lib/content/batch.ts';
import {validateThreadsPost,type FarmAccount} from '../src/lib/farm-contract.ts';
import type {Candidate} from '../src/lib/content/sources.ts';
import type {HistoryPost} from '../src/lib/content/assign.ts';

const NOW=new Date('2026-12-01T20:00:00Z');
const DAY='2026-12-01';
const acct=(n:number,over:Partial<FarmAccount>={}):FarmAccount=>({id:`a${n}`,platform:'threads',handle:`h${n}`,status:'warming',phone:'p',profile:'x',warm_start:null,program_id:null,program_name:null,...over});
const TEXTS=[
 'What is the first thing you check before you agree to film for a brand?',
 'Batching three videos on one afternoon saved my whole week of editing.',
 'Usage rights deserve their own line in every quote you send out.',
 'Do you film raw footage first or write the hook before anything else?',
 'Late invoices taught me to ask about payment terms on the very first call.',
 'Natural window light beats a cheap ring lamp for most beauty clips.',
 'How long do you wait before following up on a pitch that got no answer?',
 'A short portfolio with five strong clips works better than twenty weak ones.',
 'Gifted collabs can be fine when the product truly fits your audience.',
 'Which editing app do you keep coming back to after trying all the others?',
];
const item=(i:number)=>({status:'ok',is_reply:false,text:`source post number ${i} about ${TEXTS[i]}`,url:`https://threads.net/p/${i}`,author_username:`author${i}`,published_at:'2026-11-20T10:00:00Z',like_count:10-i,search_term:'ugc'});
const sheetCand=(i:number):Candidate=>({origin:'sheet',query:'',author:`sheet${i}`,postedAt:null,url:`sheet:${i}`,text:`sheet idea ${TEXTS[i]}`,metrics:{}});

type Fixture={history?:HistoryPost[];items?:unknown[]|'running'|'failed';refused?:string;sheet?:Candidate[];draftText?:(i:number)=>string};
function make(accounts:FarmAccount[],fx:Omit<Partial<BatchDeps>,keyof Fixture>&Fixture={}){
 const {history,items,refused,sheet,draftText,...over}=fx;
 const s={batch:null as Batch|null,leased:false,posts:new Map<string,ContentPost>(),sources:new Map<string,Candidate[]>(),submits:[] as string[],finds:[] as string[],claims:0,releases:0,starts:0,farm:new Map<string,string>()};
 const deps:BatchDeps={
  now:()=>NOW,
  settings:async()=>({enabled:true,hourNy:9}),
  claim:async(day)=>{s.claims++;if(s.leased)return null;s.batch??={day,state:'collecting',apifyRunId:null,queries:[],note:null};return structuredClone(s.batch);},
  release:async()=>{s.releases++;},
  save:async(b)=>{s.batch=structuredClone(b);},
  accounts:async()=>accounts,
  history:async()=>history??[],
  recentQueries:async()=>[],
  startCollection:async()=>{s.starts++;return refused?{refused}:{apifyRunId:'run1'};},
  collected:async()=>items??TEXTS.map((_,i)=>item(i)),
  sheet:async()=>sheet??[],
  saveSources:async(day,c)=>{s.sources.set(day,[...(s.sources.get(day)??[]),...c]);},
  sources:async(day)=>s.sources.get(day)??[],
  write:async(c,n)=>c.slice(0,n).map((x,i)=>({sourceUrl:x.url,text:draftText?draftText(i):TEXTS[TEXTS.findIndex(t=>x.text.endsWith(t))]??`plain text ${i} ${x.text}`,form:'question' as const})),
  posts:async(day)=>[...s.posts.values()].filter(p=>p.day===day).map(p=>structuredClone(p)),
  savePost:async(p)=>{s.posts.set(p.externalId,structuredClone(p));},
  submit:async(b)=>{s.submits.push(b.external_id);s.farm.set(b.external_id,'awaiting_approval');return {state:'awaiting_approval'};},
  find:async(id)=>{s.finds.push(id);const st=s.farm.get(id);return st?{state:st}:null;},
  openPosts:async(since,limit)=>[...s.posts.values()].filter(p=>p.day>=since&&OPEN.includes(p.state)).sort((a,b)=>a.day.localeCompare(b.day)).slice(0,limit).map(p=>structuredClone(p)),
  ...over,
 };
 return {s,deps};
}
async function run(deps:BatchDeps,max=20){
 const dids:string[]=[];
 for(let i=0;i<max;i++){const r=await advance(deps);dids.push(r.did);if(r.state==='done')break;}
 return dids;
}
const OPEN=['awaiting_approval','approved','queued','running','draft','uncertain','sending'];
const byState=(s:{posts:Map<string,ContentPost>},state:string)=>[...s.posts.values()].filter(p=>p.state===state);

test('disabled when off',async()=>{
 const {s,deps}=make([acct(1)],{settings:async()=>({enabled:false,hourNy:9})});
 assert.equal((await advance(deps)).did,'disabled');assert.equal(s.claims,0);
});
test('idle before the hour',async()=>{
 const {s,deps}=make([acct(1)],{settings:async()=>({enabled:true,hourNy:16})});
 const r=await advance(deps);assert.equal(r.did,'idle');assert.equal(r.day,DAY);assert.equal(s.claims,0);
});
test('force ignores the hour but not the enabled flag',async()=>{
 const {s,deps}=make([acct(1)],{settings:async()=>({enabled:true,hourNy:23})});
 const r=await advance(deps,{force:true});assert.equal(r.did,'collect_started');assert.equal(s.claims,1);
 const off=make([acct(1)],{settings:async()=>({enabled:false,hourNy:0})});
 assert.equal((await advance(off.deps,{force:true})).did,'disabled');assert.equal(off.s.claims,0);
});
test('lease blocks a second tick',async()=>{
 const {s,deps}=make([acct(1)]);s.leased=true;
 const r=await advance(deps);assert.equal(r.did,'leased');assert.equal(s.starts,0);assert.equal(s.releases,0);
});
test('collection failure falls back',async()=>{
 const {s,deps}=make([acct(1),acct(2)],{refused:'apify budget spent',sheet:[sheetCand(1),sheetCand(2)]});
 const r=await advance(deps);assert.equal(r.state,'writing');assert.equal(s.batch?.note,'apify budget spent');assert.equal(s.sources.get(DAY)?.length,2);
 await run(deps);assert.equal(byState(s,'awaiting_approval').length,2);
 assert.deepEqual(byState(s,'awaiting_approval').map(p=>p.sourceUrl).sort(),['sheet:1','sheet:2']);
 const failed=make([acct(1),acct(2)],{items:'failed'});
 await run(failed.deps);assert.equal(failed.s.submits.length,0);
 assert.deepEqual(byState(failed.s,'skipped').map(p=>p.error),['no sources','no sources']);
});
test('full happy path ends done with N awaiting_approval and N distinct external_ids',async()=>{
 const accounts=[acct(1),acct(2,{status:'ready'}),acct(3,{status:'live'}),acct(4,{status:'needs_human'}),acct(5,{platform:'reddit'})];
 const {s,deps}=make(accounts,{items:'running'});
 assert.equal((await advance(deps)).did,'collect_started');assert.equal(s.batch?.apifyRunId,'run1');assert.equal(s.batch?.queries.length,4);
 assert.equal((await advance(deps)).did,'collecting');
 deps.collected=async()=>TEXTS.map((_,i)=>item(i));
 const dids=await run(deps);
 assert.deepEqual(dids,['collected','written','submitted:3']);
 const ok=byState(s,'awaiting_approval');assert.equal(ok.length,3);
 assert.deepEqual(ok.map(p=>p.externalId).sort(),['daily:2026-12-01:threads:a1','daily:2026-12-01:threads:a2','daily:2026-12-01:threads:a3']);
 assert.equal(new Set(s.submits).size,3);assert.equal(s.submits.length,3);
 assert.equal((await advance(deps)).did,'done');assert.equal(s.submits.length,3);
 assert.equal(s.releases,s.claims);
});
test('uncertain is reconciled before resend',async()=>{
 const {s,deps}=make([acct(1)]);let n=0;
 deps.submit=async(b)=>{n++;s.submits.push(b.external_id);if(n===1){s.farm.set(b.external_id,'awaiting_approval');throw Error('network down');}return {state:'awaiting_approval'};};
 await run(deps,4);
 const [p]=[...s.posts.values()];assert.equal(p.state,'uncertain');assert.equal(s.submits.length,1);
 const r=await advance(deps);assert.equal(r.state,'done');
 assert.equal(s.submits.length,1);assert.deepEqual(s.finds,[p.externalId]);assert.equal(s.posts.get(p.externalId)?.state,'awaiting_approval');
 const lost=make([acct(1)]);let m=0;
 lost.deps.submit=async(b)=>{m++;lost.s.submits.push(b.external_id);if(m===1)throw Object.assign(Error('bad gateway'),{status:502});return {state:'awaiting_approval'};};
 await run(lost.deps,4);await advance(lost.deps);
 assert.deepEqual(lost.s.submits,['daily:2026-12-01:threads:a1','daily:2026-12-01:threads:a1']);assert.deepEqual(lost.s.finds,['daily:2026-12-01:threads:a1']);
 assert.equal(byState(lost.s,'awaiting_approval').length,1);
});
test('409 skips',async()=>{
 const {s,deps}=make([acct(1),acct(2)]);
 deps.submit=async(b)=>{s.submits.push(b.external_id);if(b.account_id==='a1')throw Object.assign(Error('external_id taken'),{status:409});return {state:'awaiting_approval'};};
 const dids=await run(deps);assert.equal(dids.at(-1),'submitted:2');
 assert.equal(s.posts.get('daily:2026-12-01:threads:a1')?.state,'skipped');assert.equal(s.posts.get('daily:2026-12-01:threads:a1')?.error,'external_id taken');
 assert.equal(s.posts.get('daily:2026-12-01:threads:a2')?.state,'awaiting_approval');assert.equal(s.batch?.state,'done');
});
test('six per call',async()=>{
 const {s,deps}=make(Array.from({length:8},(_,i)=>acct(i+1)));
 const dids=await run(deps);
 assert.deepEqual(dids,['collect_started','collected','written','submitted:6','submitted:2']);
 assert.equal(s.submits.length,8);assert.equal(new Set(s.submits).size,8);
});
test('already-posted account gets no slot',async()=>{
 const history:HistoryPost[]=[{accountId:'a1',day:DAY,text:'posted from FARM directly',sourceUrl:null}];
 const {s,deps}=make([acct(1),acct(2),acct(3)],{history});
 await deps.savePost({externalId:'manual:a2',day:DAY,accountId:'a2',handle:'h2',sourceUrl:null,text:'x',form:'tip',state:'awaiting_approval',error:null});
 await run(deps);
 assert.deepEqual(s.submits,['daily:2026-12-01:threads:a3']);
 assert.equal(s.posts.has('daily:2026-12-01:threads:a1'),false);assert.equal(s.posts.has('daily:2026-12-01:threads:a2'),false);
});
test('writer failure skips every slot',async()=>{
 const {s,deps}=make([acct(1),acct(2)],{write:async()=>{throw Error('model timeout');}});
 await run(deps);assert.equal(s.submits.length,0);
 assert.deepEqual(byState(s,'skipped').map(p=>p.error),['writer failed: model timeout','writer failed: model timeout']);
 assert.equal(s.batch?.state,'done');
});
test('validation failure skips without submitting',async()=>{
 const {s,deps}=make([acct(1)],{draftText:()=>'Full guide at www.example.com for everyone'});
 await run(deps);assert.equal(s.submits.length,0);
 const [p]=[...s.posts.values()];assert.equal(p.state,'skipped');assert.match(p.error??'',/link/);
});
test('release is called even when a dep throws',async()=>{
 const {s,deps}=make([acct(1)],{startCollection:async()=>{throw Error('apify down');}});
 await assert.rejects(advance(deps),/apify down/);assert.equal(s.releases,1);
});
test('validateThreadsPost checks the account, the id and the text',()=>{
 const ok={external_id:'daily:2026-12-01:threads:a1',account_id:'a1',text:'A plain question for creators?'};
 assert.deepEqual(validateThreadsPost(ok,[acct(1)]),ok);
 assert.throws(()=>validateThreadsPost(ok,[acct(1,{status:'needs_human'})]));
 assert.throws(()=>validateThreadsPost(ok,[acct(1,{platform:'reddit'})]));
 assert.throws(()=>validateThreadsPost({...ok,external_id:'bad id'},[acct(1)]));
 assert.throws(()=>validateThreadsPost({...ok,text:'ask @someone'},[acct(1)]),/@mention/);
});
const resumed=(state:Batch['state'],postState:string)=>{
 const m=make([acct(1)]);
 m.s.batch={day:DAY,state,apifyRunId:'run1',queries:[],note:null};
 const id='daily:2026-12-01:threads:a1';
 m.s.posts.set(id,{externalId:id,day:DAY,accountId:'a1',handle:'h1',sourceUrl:'https://threads.net/p/0',text:TEXTS[0],form:'question',state:postState,error:null});
 return {...m,id};
};
test('a batch interrupted after writing still submits its posts',async()=>{
 const {s,deps,id}=resumed('writing','prepared');
 await run(deps,3);
 assert.deepEqual(s.submits,[id]);assert.equal(s.posts.get(id)?.state,'awaiting_approval');assert.equal(s.batch?.state,'done');
});
test('a post left in sending is found before any resend',async()=>{
 const {s,deps,id}=resumed('submitting','sending');s.farm.set(id,'awaiting_approval');
 const r=await advance(deps);
 assert.deepEqual(s.finds,[id]);assert.equal(s.submits.length,0);assert.equal(s.posts.get(id)?.state,'awaiting_approval');assert.equal(r.state,'done');
});
test('find throwing leaves the post uncertain without a submit',async()=>{
 const {s,deps,id}=resumed('submitting','sending');
 deps.find=async()=>{throw Error('farm unreachable');};
 const r=await advance(deps);
 assert.equal(s.submits.length,0);assert.equal(s.posts.get(id)?.state,'uncertain');assert.equal(s.posts.get(id)?.error,'farm unreachable');assert.equal(r.state,'submitting');
});
test('a writer crash before the rows are saved never buys a second write',async()=>{
 let writes=0,crashed=false;
 const {s,deps}=make([acct(1),acct(2)]);
 const write=deps.write,savePost=deps.savePost;
 deps.write=async(c,n)=>{writes++;return write(c,n);};
 deps.savePost=async(p)=>{if(writes&&!crashed){crashed=true;throw Error('process killed');}return savePost(p);};
 await advance(deps);await advance(deps);
 await assert.rejects(advance(deps),/process killed/);
 assert.equal(s.batch?.state,'writing');
 await run(deps);
 assert.equal(writes,1);assert.equal(s.submits.length,0);assert.equal(s.batch?.state,'done');
 assert.deepEqual(byState(s,'skipped').map(p=>p.error),['writer interrupted','writer interrupted']);
});
test('a broken sheet is noted and the day goes on',async()=>{
 const {s,deps}=make([acct(1)]);
 deps.sheet=async()=>{throw Error('Sheet unavailable: 500 <html>https://docs.google.com/x?key=abc</html>');};
 await advance(deps);const r=await advance(deps);
 assert.equal(r.state,'writing');assert.equal(s.batch?.note,'Sheet unavailable');assert.equal(s.sources.get(DAY)?.length,10);
 await run(deps);assert.equal(byState(s,'awaiting_approval').length,1);
 const both=make([acct(1)],{refused:'apify budget spent'});
 both.deps.sheet=async()=>{throw Error('Sheet larger than 2 MB');};
 const b=await advance(both.deps);
 assert.equal(b.state,'writing');assert.equal(both.s.batch?.note,'apify budget spent; Sheet larger than 2 MB');
});
test('a done batch refreshes FARM states of open posts',async()=>{
 const {s,deps,id}=resumed('done','awaiting_approval');s.farm.set(id,'delivered');
 const old='daily:2026-11-28:threads:a1';
 s.posts.set(old,{externalId:old,day:'2026-11-28',accountId:'a1',handle:'h1',sourceUrl:null,text:TEXTS[1],form:'tip',state:'queued',error:null});
 const r=await advance(deps);
 assert.equal(r.did,'done');assert.equal(s.submits.length,0);
 assert.equal(s.posts.get(id)?.state,'delivered');assert.equal(s.posts.get(old)?.state,'queued');
});
test('refresh errors never fail the tick',async()=>{
 const {s,deps,id}=resumed('done','awaiting_approval');
 deps.find=async()=>{throw Error('farm unreachable');};
 assert.equal((await advance(deps)).did,'done');assert.equal(s.posts.get(id)?.state,'awaiting_approval');
 deps.openPosts=async()=>{throw Error('db down');};
 assert.equal((await advance(deps)).did,'done');
});
test('refresh reads at most ten posts',async()=>{
 const {s,deps}=resumed('done','delivered');
 for(let i=0;i<14;i++){const id=`daily:2026-11-2${i%5+5}:threads:b${i}`;s.posts.set(id,{externalId:id,day:`2026-11-2${i%5+5}`,accountId:`b${i}`,handle:'h',sourceUrl:null,text:'t',form:'tip',state:'approved',error:null});}
 await advance(deps);assert.equal(s.finds.length,10);
});
test('accounts FARM says cannot post get no slot, no row and no model call',async()=>{
 let asked=0;
 const {s,deps}=make([acct(1),acct(2,{can_post:false,post_blocked:'phone disabled'}),acct(3,{can_post:true,post_blocked:null})],{write:async(c,n)=>{asked=n;return c.slice(0,n).map((x,i)=>({sourceUrl:x.url,text:TEXTS[i],form:'tip' as const}));}});
 await run(deps);
 assert.equal(asked,4);
 assert.deepEqual([...s.posts.values()].map(p=>p.accountId).sort(),['a1','a3']);
 assert.equal(s.submits.length,2);
});
test('all accounts blocked: no rows, batch done',async()=>{
 let calls=0;
 const {s,deps}=make([acct(1,{can_post:false,post_blocked:'profile disabled'})],{write:async()=>{calls++;return [];}});
 await run(deps);
 assert.equal(calls,0);assert.equal(s.posts.size,0);assert.equal(s.batch?.state,'done');
});
test('a prepared post whose account became blocked is skipped at submit',async()=>{
 const accounts=[acct(1)];
 const {s,deps}=make(accounts);
 for(let i=0;i<20&&s.batch?.state!=='submitting';i++)await advance(deps);
 accounts[0]={...accounts[0],can_post:false,post_blocked:'phone disabled'};
 await run(deps);
 assert.equal(s.submits.length,0);
 const p=[...s.posts.values()][0];assert.equal(p.state,'skipped');assert.match(p.error!,/не может публиковать — phone disabled/);
});
test('validateThreadsPost refuses can_post false, treats a missing field as postable',()=>{
 const body={external_id:'daily:x:threads:a1',account_id:'a1',text:'Raw footage should be priced on its own line.'};
 assert.throws(()=>validateThreadsPost(body,[acct(1,{can_post:false,post_blocked:'phone disabled'})]),/не может публиковать — phone disabled/);
 assert.equal(validateThreadsPost(body,[acct(1)]).account_id,'a1');
 assert.equal(validateThreadsPost(body,[acct(1,{can_post:true})]).account_id,'a1');
});
