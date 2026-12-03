import {validateThreadsPost,type FarmAccount} from '../farm-contract.ts';
import {assign,type HistoryPost,type Slot} from './assign.ts';
import {shortReason} from './redact.ts';
import {pickQueries,targetDay} from './rotation.ts';
import {parseThreadsItems,rankCandidates,type Candidate} from './sources.ts';
import type {Draft} from './writer.ts';

export type Batch={day:string;state:'collecting'|'writing'|'submitting'|'done';apifyRunId:string|null;queries:string[];note:string|null};
export type ContentPost={externalId:string;day:string;accountId:string;handle:string;sourceUrl:string|null;text:string;form:string;state:string;error:string|null};
type Body={external_id:string;account_id:string;text:string};
export type BatchDeps={
 now():Date;
 settings():Promise<{enabled:boolean;hourNy:number}>;
 claim(day:string,leaseMs:number):Promise<Batch|null>;
 release(day:string):Promise<void>;
 save(b:Batch):Promise<void>;
 accounts():Promise<FarmAccount[]>;
 history(sinceDay:string):Promise<HistoryPost[]>;
 recentQueries(sinceDay:string):Promise<{day:string;query:string}[]>;
 startCollection(day:string,queries:string[]):Promise<{apifyRunId:string}|{refused:string}>;
 collected(apifyRunId:string):Promise<'running'|'failed'|unknown[]>;
 sheet():Promise<Candidate[]>;
 saveSources(day:string,c:Candidate[]):Promise<void>;
 sources(day:string):Promise<Candidate[]>;
 write(c:Candidate[],n:number):Promise<Draft[]>;
 posts(day:string):Promise<ContentPost[]>;
 savePost(p:ContentPost):Promise<void>;
 submit(body:Body):Promise<{state:string}>;
 find(externalId:string):Promise<{state:string}|null>;
 openPosts(sinceDay:string,limit:number):Promise<ContentPost[]>;
};

const LEASE_MS=300000;
const PER_CALL=6;
const REFRESH_CAP=10;
const ELIGIBLE=['warming','ready','live'];
const PENDING=['sending','uncertain'];
const SKIP_STATUS=[404,409,422];

const nyHour=(d:Date)=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',hourCycle:'h23'}).format(d));
const shiftDay=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*864e5).toISOString().slice(0,10);
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const farmStatus=(e:unknown)=>{const s=(e as {status?:unknown}|null)?.status;return typeof s==='number'?s:null;};
export const externalIdFor=(day:string,accountId:string)=>`daily:${day}:threads:${accountId}`;

export async function advance(deps:BatchDeps,opts:{force?:boolean}={}):Promise<{day:string;state:string;did:string}>{
 const now=deps.now(),day=targetDay(now);
 const s=await deps.settings();
 if(!s.enabled)return {day,state:'idle',did:'disabled'};
 if(!opts.force&&nyHour(now)<s.hourNy)return {day,state:'idle',did:'idle'};
 const batch=await deps.claim(day,LEASE_MS);
 if(!batch)return {day,state:'leased',did:'leased'};
 try{
  const did=await step(deps,batch,now);
  await refresh(deps,day,did==='done'?null:day);
  return {day,state:batch.state,did};
 }finally{await deps.release(day);}
}

async function refresh(deps:BatchDeps,day:string,skipDay:string|null):Promise<void>{
 let open:ContentPost[];
 try{open=await deps.openPosts(shiftDay(day,-7),REFRESH_CAP);}catch{return;}
 for(const p of open.filter(x=>x.day!==skipDay).slice(0,REFRESH_CAP)){
  try{
   const found=await deps.find(p.externalId);
   if(found&&found.state!==p.state){p.state=found.state;await deps.savePost(p);}
  }catch{}
 }
}

async function moveTo(deps:BatchDeps,b:Batch,state:Batch['state']){b.state=state;await deps.save(b);}

async function step(deps:BatchDeps,b:Batch,now:Date):Promise<string>{
 if(b.state==='collecting')return collect(deps,b,now);
 if(b.state==='writing')return write(deps,b,now);
 if(b.state==='submitting')return submit(deps,b);
 return 'done';
}

async function fallBack(deps:BatchDeps,b:Batch,note:string|null,parsed:Candidate[]):Promise<string>{
 if(note!==null)b.note=note;
 let sheet:Candidate[]=[];
 try{sheet=await deps.sheet();}
 catch(e){const reason=shortReason(message(e),'Sheet');b.note=b.note?`${b.note}; ${reason}`:reason;}
 await deps.saveSources(b.day,[...parsed,...sheet]);
 await moveTo(deps,b,'writing');
 return 'collected';
}

async function collect(deps:BatchDeps,b:Batch,now:Date):Promise<string>{
 if(!b.apifyRunId){
  b.queries=pickQueries(b.day,await deps.recentQueries(shiftDay(b.day,-3)));
  await deps.save(b);
  const r=await deps.startCollection(b.day,b.queries);
  if('refused' in r)return fallBack(deps,b,r.refused,[]);
  b.apifyRunId=r.apifyRunId;
  await deps.save(b);
  return 'collect_started';
 }
 const r=await deps.collected(b.apifyRunId);
 if(r==='running')return 'collecting';
 if(r==='failed')return fallBack(deps,b,'collection failed',[]);
 return fallBack(deps,b,null,parseThreadsItems(r,'',now));
}

async function write(deps:BatchDeps,b:Batch,now:Date):Promise<string>{
 const [accounts,history,existing]=await Promise.all([deps.accounts(),deps.history(shiftDay(b.day,-90)),deps.posts(b.day)]);
 const taken=new Set([...existing.map(p=>p.accountId),...history.filter(h=>h.day===b.day).map(h=>h.accountId)]);
 const slots:Slot[]=accounts.filter(a=>a.platform==='threads'&&ELIGIBLE.includes(a.status)&&a.can_post!==false&&!taken.has(a.id)).map(a=>({accountId:a.id,handle:a.handle}));
 if(!slots.length){await moveTo(deps,b,'submitting');return 'written';}
 const row=(slot:Slot,fields:Partial<ContentPost>):ContentPost=>({externalId:externalIdFor(b.day,slot.accountId),day:b.day,accountId:slot.accountId,handle:slot.handle,sourceUrl:null,text:'',form:'',state:'skipped',error:null,...fields});
 const sources=await deps.sources(b.day);
 let rows:ContentPost[];
 if(!sources.length)rows=slots.map(s=>row(s,{error:'no sources'}));
 else{
  const ranked=rankCandidates(sources,now);
  for(const s of slots)await deps.savePost(row(s,{error:'writer interrupted'}));
  let drafts:Draft[]|null=null,failure='';
  try{drafts=await deps.write(ranked,Math.min(2*slots.length,sources.length));}catch(e){failure='writer failed: '+message(e);}
  if(!drafts)rows=slots.map(s=>row(s,{error:failure}));
  else{
   const r=assign(b.day,slots,drafts,ranked,history);
   rows=[...r.assigned.map(({slot,draft})=>row(slot,{sourceUrl:draft.sourceUrl,text:draft.text,form:draft.form,state:'prepared'})),...r.skipped.map(({slot,reason})=>row(slot,{error:reason}))];
  }
 }
 for(const p of rows)await deps.savePost(p);
 await moveTo(deps,b,'submitting');
 return 'written';
}

async function submit(deps:BatchDeps,b:Batch):Promise<string>{
 const [posts,accounts]=await Promise.all([deps.posts(b.day),deps.accounts()]);
 const queue=[...posts.filter(p=>PENDING.includes(p.state)),...posts.filter(p=>p.state==='prepared')].slice(0,PER_CALL);
 for(const p of queue)await send(deps,p,accounts);
 if(!posts.some(p=>PENDING.includes(p.state)||p.state==='prepared'))await moveTo(deps,b,'done');
 return `submitted:${queue.length}`;
}

async function send(deps:BatchDeps,p:ContentPost,accounts:FarmAccount[]):Promise<void>{
 if(PENDING.includes(p.state)){
  let found:{state:string}|null;
  try{found=await deps.find(p.externalId);}catch(e){p.state='uncertain';p.error=message(e);await deps.savePost(p);return;}
  if(found){p.state=found.state;p.error=null;await deps.savePost(p);return;}
 }
 let body:Body;
 try{body=validateThreadsPost({external_id:p.externalId,account_id:p.accountId,text:p.text},accounts);}
 catch(e){p.state='skipped';p.error=message(e);await deps.savePost(p);return;}
 p.state='sending';p.error=null;
 await deps.savePost(p);
 try{
  const r=await deps.submit(body);
  p.state=r.state;p.error=null;
 }catch(e){
  const s=farmStatus(e);
  p.state=s!==null&&SKIP_STATUS.includes(s)?'skipped':'uncertain';
  p.error=message(e);
 }
 await deps.savePost(p);
}
