import {conversationFingerprint,draftContextCurrent,MAIL_CONTEXT_VERSION} from './conversation-safety';
import 'server-only';
import {cleanOwnerSummary} from './writing-style';
import {db,all} from './db';
import {environment,loadRecord,saveRecord,decodeRecord,api,telegram,campaigns} from './promy-bot/store';
import {createAgentRuntime} from './promy-bot/agent-runtime';
import {readyDraft,latestDrafts} from './draft-approval';
import {analyzeConversations} from './promy-bot/mail-analysis';
import {campaignHistory,mailSnapshot} from './hub-data';
import {apifyCandidates,liveApifyConversation,apifyRuntime} from './apify-mail';
import {generateAnswer} from './promy-bot/generate';
import {composeReplyMacro} from './promy-bot/reply-macro';
import {CREATOR_POLICY,CREATOR_POLICY_VERSION,creatorPolicyIssue,deferDraftPricing,deferPricingSummary} from './creator-policy';
import {automaticFollowupAllowed,followupDue,followupCurrent,followupInstruction,followupProposal} from './followup-policy';
const runtime=(env:any)=>createAgentRuntime({env,api,telegram,loadRecord,saveRecord,campaigns});
async function contextFor(env:any,job:any){return job.mailSource==='apify'?(await liveApifyConversation(env,job.creatorId)).context:runtime(env).getThread(job.emailId,{includeReferences:false})}
async function allowed(env:any,c:any){const s=await loadRecord(env,'threadstate:'+c.thread.id);return !s?.closed&&s?.status!=='closed'&&!(Date.parse(s?.snoozedUntil||'')>Date.now())}
export async function queueAutomaticMail(){
 const env=environment(),lease=await loadRecord(env,'_auto_mail_scan');if(lease?.until>Date.now())return {busy:true,queued:0};await saveRecord(env,'_auto_mail_scan',{until:Date.now()+55000});
 try{const {queueStaleDraftRefresh}=await import('./draft-workspace');const redditRefresh=await queueStaleDraftRefresh('reddit',10);const apifyRefresh=await queueStaleDraftRefresh('apify',10);const r=runtime(env),[snapshot,queue,rows,apify,history]=await Promise.all([mailSnapshot(),loadRecord(env,'agent_jobs'),all<any>((f,t)=>db.from('promy_bot_records').select('id,value').like('id','draft:%').order('id').range(f,t)),apifyCandidates(),campaignHistory()]);
 const drafts=rows.map(x=>decodeRecord(x.value)),jobs=queue?.items||[];let queued=0,followups=0;
 const blocked=(emailId:string,kind:string,anchor?:string)=>drafts.some(d=>d.emailId===emailId&&(d.kind||'reply')===kind&&(kind!=='followup'||d.followupAnchor===anchor||d.status==='sent')&&(['sending','uncertain','sent','cancelled'].includes(d.status)||d.status==='draft'&&Date.now()-Date.parse(d.createdAt)<86400000))||jobs.some((j:any)=>j.emailId===emailId&&(j.kind||'reply')===kind&&(kind!=='followup'||j.followupAnchor===anchor)&&(j.status==='new'||j.automaticPolicy===CREATOR_POLICY_VERSION&&!j.draftId));
 const add=async(c:any)=>{if(queued>=20||blocked(c.emailId,c.kind,c.followupAnchor))return;const id='auto:'+crypto.randomUUID();try{await r.enqueueJob({...c,automaticPolicy:CREATOR_POLICY_VERSION,id,source:'hub_batch',mailSource:c.mailSource,creatorId:c.creatorId||null,emailId:c.emailId,text:c.kind==='followup'?followupInstruction:'Автоматически предложи ответ на последнее входящее по полной истории и текущей CREATOR_POLICY. Дай краткое русское пояснение; если необходимо решение владельца по цене или проверке — задай конкретный вопрос. Используй уже известный бриф, не проси ссылку снова.'})}catch(e){if(e instanceof Error&&['BOT_STATE_CONFLICT','Agent queue is full'].includes(e.message))return;throw e}jobs.push({...c,status:'new',automaticPolicy:CREATOR_POLICY_VERSION});queued++;if(c.kind==='followup')followups++};
 // Alternate sources so a large Reddit backlog cannot starve Apify.
 const incoming=snapshot.complete?snapshot.threads.filter((t:any)=>t.state==='waiting_on_us'&&t.latestInboundId).sort((a:any,b:any)=>String(a.lastMessageAt).localeCompare(String(b.lastMessageAt))):[];
 for(let i=0;i<Math.max(incoming.length,apify.length)&&queued<16;i++){const t=incoming[i];if(t)await add({kind:'reply',mailSource:'reddit',emailId:t.latestInboundId,hubContext:{recipient:t.sender,eaccount:t.account,threadId:t.id,incomingText:t.messages?.find((m:any)=>m.id===t.latestInboundId)?.text,incomingAt:t.lastMessageAt}});const c=apify[i];if(c?.inst_reply_uuid)await add({kind:'reply',mailSource:'apify',creatorId:c.id,emailId:c.inst_reply_uuid,hubContext:{recipient:c.email,creatorId:c.id}})}
 if(history.complete)for(const t of (analyzeConversations(history.emails,{complete:true}).threads as any[]).filter((t:any)=>followupDue(t)).sort((a:any,b:any)=>String(a.lastMessageAt).localeCompare(String(b.lastMessageAt)))){if(queued>=20)break;await add({kind:'followup',mailSource:'reddit',emailId:t.latestInboundId,followupAnchor:t.latestMessageId,hubContext:{recipient:t.sender,eaccount:t.account,threadId:t.id,incomingAt:t.lastMessageAt}})}
 if(queued<20){const scan=await loadRecord(env,'_apify_followup_cursor'),offset=Number(scan?.offset)||0;const {data}=await db.from('creators').select('id,inst_reply_uuid').eq('source','apify').eq('needs_reply',false).eq('do_not_contact',false).is('unsubscribed_at',null).is('bounced_at',null).not('inst_reply_uuid','is',null).order('last_reply_at',{ascending:false}).order('id').range(offset,offset+2);await saveRecord(env,'_apify_followup_cursor',{offset:(data?.length||0)<3?0:offset+3});for(const c of data||[]){if(queued>=20)break;try{const v=await liveApifyConversation(env,c.id);if(followupDue(v.context.thread))await add({kind:'followup',mailSource:'apify',creatorId:c.id,emailId:v.context.canonical.id,followupAnchor:v.context.thread.latestMessageId})}catch{}}}
 for(let i=0;i<Math.max(incoming.length,apify.length)&&queued<20;i++){const t=incoming[i];if(t)await add({kind:'reply',mailSource:'reddit',emailId:t.latestInboundId,hubContext:{recipient:t.sender,incomingAt:t.lastMessageAt}});const c=apify[i];if(c?.inst_reply_uuid)await add({kind:'reply',mailSource:'apify',creatorId:c.id,emailId:c.inst_reply_uuid,hubContext:{recipient:c.email,creatorId:c.id}})}
 const result={queued,followups,pricingUpdated:(redditRefresh.pricingUpdated||0)+(apifyRefresh.pricingUpdated||0),at:new Date().toISOString(),limit:20,sent:0};await saveRecord(env,'_auto_mail_status',result);return result;
 }finally{await saveRecord(env,'_auto_mail_scan',{until:0})}
}
export async function completeFollowupJob(env:any,job:any,args:any){
 if(job.status!=='new')return {id:job.id,status:job.status,alreadyProcessed:true};
 const c=await contextFor(env,job);if(!followupCurrent(c,job.followupAnchor)||!await allowed(env,c)){const q=await loadRecord(env,'agent_jobs');Object.assign(q.items.find((j:any)=>j.id===job.id),{status:'completed',skipped:'thread_changed'});await saveRecord(env,'agent_jobs',q);return {id:job.id,status:'completed',skipped:true}}
 const proposal=followupProposal(String(args.answer||'').slice(0,3500),String(args.draftBody||'').trim(),!!args.requiresClarification),text=deferDraftPricing(proposal.draftBody,c.briefContext),answer=text?deferPricingSummary(cleanOwnerSummary(proposal.answer),c.briefContext):proposal.answer;if(text.length>2800||creatorPolicyIssue(text))throw Error('FOLLOWUP_INVALID');
 let draft:any=null;if(text&&!proposal.requiresClarification){const inst=await loadRecord(env,'instantly'),email=c.canonical;draft={id:crypto.randomUUID().slice(0,8),kind:'followup',previousVersion:job.hubContext?.previousDraft||null,revisionOf:job.hubContext?.revisionOf||null,followupAnchor:job.followupAnchor,status:'draft',createdAt:new Date().toISOString(),emailId:email.id,campaign:email.campaign_id,threadId:email.thread_id,eaccount:email.eaccount,recipient:email.from_address_email,subject:/^re:/i.test(email.subject)?email.subject:'Re: '+email.subject,mailSource:job.mailSource,creatorId:job.creatorId||null,incomingText:email.body.text,incomingAt:email.timestamp_email,lastOutboundAt:c.thread.lastMessageAt,lastOutboundText:c.thread.messages.find((m:any)=>m.id===job.followupAnchor)?.text,summary:answer,jobId:job.id,source:'hub_batch',briefContext:c.briefContext,contextVersion:MAIL_CONTEXT_VERSION,conversationFingerprint:await conversationFingerprint(c)};Object.assign(draft,await composeReplyMacro((path,body)=>api(inst.key,path,body),{body:text,recipient:draft.recipient,eaccount:draft.eaccount,campaignId:draft.campaign,incomingText:email.body.text}));await saveRecord(env,'draft:'+draft.id,draft)}
 const q=await loadRecord(env,'agent_jobs'),saved=q.items.find((j:any)=>j.id===job.id);Object.assign(saved,{status:'completed',answer,draftId:draft?.id||null,requiresClarification:!draft,hubContext:{recipient:c.canonical.from_address_email,incomingText:c.canonical.body.text,incomingAt:c.canonical.timestamp_email,creatorId:job.creatorId}});await saveRecord(env,'agent_jobs',q);await saveRecord(env,'decision:followup:'+job.emailId+':'+job.followupAnchor,{id:'decision:followup:'+job.id,emailId:job.emailId,kind:'followup',status:draft?'resolved':'needs_decision',answer,context:saved.hubContext,mailSource:job.mailSource,creatorId:job.creatorId,createdAt:new Date().toISOString()});return {id:job.id,status:'completed',draftId:draft?.id||null};
}
export async function processFollowupJob(env:any,job:any){const c=await contextFor(env,job);if(!followupCurrent(c,job.followupAnchor))return {processed:true,...await completeFollowupJob(env,job,{answer:'Переписка изменилась.'})};const result=await generateAnswer({ownerInstruction:followupInstruction+"\nИнструкция владельца: "+job.text,conversation:c,policy:CREATOR_POLICY});return {processed:true,...await completeFollowupJob(env,job,result)}}
export async function sendFollowupDraft(env:any,d:any,automatic=false){
 const id='draft:'+d.id;
 const fresh=await loadRecord(env,id);
 if(!fresh||fresh.status!=='draft'||fresh.body!==d.body||fresh.html!==d.html)return {status:fresh?.status||'stale'};
 d=fresh;
 const c=await contextFor(env,d);
 if(!await draftContextCurrent(d,c)||!followupCurrent(c,d.followupAnchor)||!await allowed(env,c)||c.canonical.from_address_email!==d.recipient||c.canonical.eaccount!==d.eaccount||c.thread.id!==d.threadId){
  d.status='stale';await saveRecord(env,id,d);return {status:'stale'};
 }
 if(automatic){
  const contact=await db.from('creators').select('do_not_contact,unsubscribed_at,bounced_at').eq('email',d.recipient.toLowerCase()).throwOnError();
  if(contact.data?.some((r:any)=>r.do_not_contact||r.unsubscribed_at||r.bounced_at)||!automaticFollowupAllowed(c)){
   d.status='cancelled';await saveRecord(env,id,d);return {status:'cancelled'};
  }
 }
 const inst=await loadRecord(env,'instantly');
 const claim='followup-send:'+d.emailId+':'+d.followupAnchor;
 if(await loadRecord(env,claim))return {status:'already_claimed'};
 // Shared by manual and automatic sending. A lost response is never retried.
 await saveRecord(env,claim,{draftId:d.id,at:new Date().toISOString()});
 d.status='sending';await saveRecord(env,id,d);
 try{
  const sent=await api(inst.key,'/emails/reply',{eaccount:d.eaccount,reply_to_uuid:d.emailId,subject:d.subject,body:{text:d.body,html:d.html}});
  if(!sent?.id)throw Error('FOLLOWUP_RECEIPT_MISSING');
  d.status='sent';d.sentId=sent.id;d.sentAt=new Date().toISOString();d.sentAutomatically=automatic;
 }catch{d.status='uncertain'}
 await saveRecord(env,id,d);
 return {status:d.status,sentAt:d.sentAt||null};
}

export async function sendAutomaticFollowups(){
 const env=environment();
 if(!await loadRecord(env,'instantly'))return {sent:0};
 const rows=await all<any>((from,to)=>db.from('promy_bot_records').select('value').like('id','draft:%').order('id').range(from,to).throwOnError());
 const drafts=rows.map(row=>decodeRecord(row.value));
 const alreadySent=new Set(drafts.filter(d=>d.kind==='followup'&&['sending','sent','uncertain'].includes(d.status)).map(d=>d.emailId));
 const candidates=latestDrafts(drafts).filter(d=>d.kind==='followup'&&readyDraft(d)&&typeof d.jobId==='string'&&d.jobId.startsWith('auto:')&&!alreadySent.has(d.emailId));
 let sent=0;
 for(const draft of candidates.slice(0,2)){
  try{if((await sendFollowupDraft(environment(),draft,true)).status==='sent')sent++}
  catch(e){if(e instanceof Error&&e.message==='INSTANTLY_429')break;console.error('automatic_followup_failed', e instanceof Error ? e.name : 'unknown')}
 }
 return {sent,ready:candidates.length};
}
