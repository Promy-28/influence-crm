import {createHmac,timingSafeEqual} from 'node:crypto';
import {REPLY_BANNER,renderReplyMacro} from './promy-bot/reply-macro.ts';
import {hasUnresolvedPlaceholder} from './promy-bot/draft-content.ts';
import {prematurePricing,pricingDeferred} from './creator-policy.ts';
import {replyCoverageIssue} from './reply-coverage.ts';
import {MAIL_CONTEXT_VERSION} from './conversation-safety.ts';
export function exactDraft(d:any){return JSON.stringify([d.id,d.emailId,d.campaign,d.threadId,d.recipient,d.eaccount,d.subject,d.body,d.html,d.status,d.mailSource||'reddit',d.creatorId||null,d.kind||'reply',d.followupAnchor||null,d.contextVersion||null,d.conversationFingerprint||null])}
export function approvalToken(d:any,secret:string){return createHmac('sha256',secret).update(exactDraft(d)).digest('hex')}
export function validDraftApproval(d:any,token:unknown,secret:string){const expected=approvalToken(d,secret);return typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)&&timingSafeEqual(Buffer.from(expected),Buffer.from(token))}
export function editableDraft(d:any,now=Date.now()){
 if(d.status!=='draft'||d.macroName!=='Reply'||!d.replyContent||!d.html||d.bannerUrl!==REPLY_BANNER||!Number.isFinite(Date.parse(d.createdAt))||now-Date.parse(d.createdAt)>86400000||Date.parse(d.createdAt)>now+300000)return false;
 try{const actual=renderReplyMacro({body:d.replyContent,firstName:d.macroFirstName,signature:d.signatureHtml});return actual.body===d.body&&actual.html===d.html}catch{return false}
}
export const APIFY_BRIEF_REPLY = `Thanks for letting us know you're interested in working with us!

Here's the brief for the video we're planning:
https://docs.google.com/document/d/1ozhQIqw8FLqMhJjcSjQhdUcLrOrb-3ozjNGcpmH3BAE/edit?usp=sharing

A quick overview:

- 43 short clips, 3 to 20 seconds each
- Raw footage only: no editing, no captions, no music
- About 2 hours of filming in one session
- No posting on your socials

Could you take a look and let us know your rate for the full set? A rough estimate is totally fine at this stage.`;
export function isApprovedApifyBrief(d:any){
 return d.mailSource==='apify'&&d.kind!=='followup'&&d.replyContent===APIFY_BRIEF_REPLY;
}
export function readyDraft(d:any,now=Date.now()){return d.contextVersion===MAIL_CONTEXT_VERSION&&/^[a-f0-9]{64}$/.test(d.conversationFingerprint||'')&&editableDraft(d,now)&&(isApprovedApifyBrief(d)||!prematurePricing(d.replyContent,d.briefContext))&&!hasUnresolvedPlaceholder(d.replyContent)&&(isApprovedApifyBrief(d)||d.kind==='followup'||!!d.editedAt||!replyCoverageIssue(d.incomingText,d.replyContent,pricingDeferred(d.briefContext)))}
export function latestDrafts(drafts:any[]){
 const newest=new Map<string,any>();
 for(const d of [...drafts].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))||b.id.localeCompare(a.id))){if(!newest.has(d.emailId))newest.set(d.emailId,d)}
 return drafts.filter(d=>d.status==='sent'||newest.get(d.emailId)?.id===d.id);
}
