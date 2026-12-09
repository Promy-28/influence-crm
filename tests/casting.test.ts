import {test} from 'node:test';
import assert from 'node:assert/strict';
import {castingCheck,castingImages,lookVerdict,pickCastingQuery,queryKey,seedTags,worthCastingProfile,type CastingQuery,type Look} from '../src/lib/casting-rules.ts';

const recent=new Date(Date.now()-3*864e5).toISOString(),old=new Date(Date.now()-60*864e5).toISOString();
const base={platform:'tiktok' as const,handle:'a',bio:'Mom of 2 | collabs: amy@gmail.com',followers:12000,posts:[{url:'u1',cover:'c1',at:recent,views:1000,lang:'en'},{url:'u2',cover:'c2',at:recent,views:3000,lang:'en'}],avatar:'av',region:'US'};

test('live US creator with email passes, no UGC needed',()=>{
 const r=castingCheck(base);assert.equal(r.reject,null);assert.equal(r.email,'amy@gmail.com');assert.equal(r.avg_views,2000);
});
test('rules reject stale, no email, foreign, tiny',()=>{
 assert.equal(castingCheck({...base,posts:[{url:'u',at:old}]}).reject,'stale');
 assert.equal(castingCheck({...base,bio:'hi'}).reject,'no_email');
 assert.equal(castingCheck({...base,region:'GB'}).reject,'not_us');
 assert.equal(castingCheck({...base,followers:200}).reject,'too_small');
 assert.equal(castingCheck({...base,followers:120000}).reject,'too_big');
 assert.equal(castingCheck({...base,followers:120000},200000).reject,null);
});
test('discovery prefilter needs email and size',()=>{
 assert.equal(worthCastingProfile(base),true);
 assert.equal(worthCastingProfile({...base,bio:'link in bio'}),false);
 assert.equal(worthCastingProfile({...base,private:true}),false);
});
test('images: avatar then covers, max 5',()=>{
 const imgs=castingImages({...base,posts:Array.from({length:8},(_,i)=>({url:'u'+i,cover:'c'+i,at:recent}))});
 assert.equal(imgs.length,5);assert.equal(imgs[0].src,'av');assert.equal(imgs[0].post,null);
});
const look=(o:Partial<Look>):Look=>({people_visible:true,gender:'female',age_min:24,age_max:30,hair:'blonde',segment:'blonde_woman',score:80,reason:'',...o});
test('look verdict: adults in range only, threshold 60',()=>{
 assert.equal(lookVerdict(look({})).status,'match');
 assert.equal(lookVerdict(look({age_min:17})).status,'no_match');
 assert.equal(lookVerdict(look({age_max:48})).status,'no_match');
 assert.equal(lookVerdict(look({score:55})).status,'no_match');
 assert.equal(lookVerdict(look({gender:'male'})).status,'no_match');
 assert.equal(lookVerdict(look({gender:'male',segment:'rugged_man',age_max:50})).status,'match');
 assert.equal(lookVerdict(look({segment:'none'})).segment,null);
});
test('query pick: furthest segment, fresh first, rests',()=>{
 const qs:CastingQuery[]=[{platform:'tiktok',kind:'hashtag',value:'a',segment:'blonde_woman'},{platform:'tiktok',kind:'hashtag',value:'b',segment:'rugged_man'},{platform:'tiktok',kind:'hashtag',value:'c',segment:'rugged_man'}];
 const now=Date.now();
 assert.equal(pickCastingQuery(qs,new Map(),{blonde_woman:10,rugged_man:50},['tiktok'],now)?.value,'b');
 const st=new Map([[queryKey(qs[1]),{key:'',runs:1,candidates:5,matches:2,lastAt:now-3600e3}]]);
 assert.equal(pickCastingQuery(qs,st,{blonde_woman:10,rugged_man:50},['tiktok'],now)?.value,'c');
 assert.equal(pickCastingQuery(qs,new Map(),{blonde_woman:398,rugged_man:200},['tiktok'],now,{blonde_woman:400,rugged_man:200})?.value,'b');
 assert.equal(pickCastingQuery(qs,new Map(),{blonde_woman:0,rugged_man:0},['tiktok'],now),null);
 assert.equal(pickCastingQuery(qs,new Map(),{blonde_woman:10,rugged_man:0},['instagram'],now),null);
});
test('seed tags skip generic and known',()=>{
 assert.deepEqual(seedTags(['#fyp #momlife #blonde','#momlife #fyp #blonde','#blonde'],new Set(['blonde'])),['momlife']);
});
