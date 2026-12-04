import 'server-only';
import {environment,loadRecord,saveRecord} from './promy-bot/store';

const interval = 3 * 24 * 60 * 60 * 1000;
const subreddits = ['Ugc_forhire','UGCSideHustle','techugc'] as const;
const title = '[HIRING] English-Speaking UGC Creators | Talking-Head Videos for a Creator App | Multiple Paid Videos';
const body = `Hey everyone! We're the team behind Promy, an app where brands find creators for their campaigns, and creators find brand campaigns to join.

We want real creators to tell people about it on camera, and we're paying per video.

**You're a good fit if you:**

- Speak fluent English
- Film with a good camera and clean audio
- Can edit your own videos (cuts, captions, pacing)
- Feel natural talking to camera

**What happens after you apply:**

1. We review your sample videos
2. If they're a fit, we email you to agree on a price per video
3. You get the brief and start filming
4. Good work = repeat orders. We're looking to buy several videos per creator

**To apply:**

1. Fill out the form (2 min): [https://docs.google.com/forms/d/e/1FAIpQLSf1WriLfyIw--21VI9K1KS7MaLXdpdbin-ltTOkXTLPDAPAgA/viewform](https://docs.google.com/forms/d/e/1FAIpQLSf1WriLfyIw--21VI9K1KS7MaLXdpdbin-ltTOkXTLPDAPAgA/viewform)
2. Comment "applied" so we can match you

All follow-up happens by email. Questions? Ask below.`;

export async function runRedditAutopost() {
  if (process.env.REDDIT_AUTOPUBLISH_ENABLED !== 'true') return {status:'disabled'};
  const {REDDIT_POST_CLIENT_ID:id,REDDIT_POST_CLIENT_SECRET:secret,REDDIT_POST_REFRESH_TOKEN:refresh,REDDIT_POST_USER_AGENT:agent}=process.env;
  if (!id || !secret || !refresh || !agent || !process.env.REDDIT_POST_FLAIR_IDS) return {status:'configuration_required'};
  let flairs: Record<string,unknown>;
  try { flairs=JSON.parse(process.env.REDDIT_POST_FLAIR_IDS); }
  catch { return {status:'invalid_flair_configuration'}; }
  if (!flairs || typeof flairs!=='object') return {status:'invalid_flair_configuration'};
  const env=environment();
  for (const subreddit of subreddits) {
    const flair=flairs[subreddit];
    if (typeof flair!=='string' || !/^[a-f0-9-]{36}$/i.test(flair)) continue;
    const key='_reddit_autopost:'+subreddit.toLowerCase();
    const previous=await loadRecord(env,key);
    if (previous?.status==='submitting'||previous?.status==='needs_review'||Date.parse(previous?.nextAt||'')>Date.now()) continue;

    // Obtaining a token is read-only with respect to Reddit content.
    const tokenResponse=await fetch('https://www.reddit.com/api/v1/access_token',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
      headers:{Authorization:'Basic '+Buffer.from(id+':'+secret).toString('base64'),'User-Agent':agent,'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'refresh_token',refresh_token:refresh}),
    });
    if (!tokenResponse.ok) return {status:'oauth_rejected',httpStatus:tokenResponse.status};
    const token=await tokenResponse.json();
    if (typeof token.access_token!=='string'||!String(token.scope||'').split(/\s+/).includes('submit')) return {status:'submit_scope_required'};

    // A versioned write claims this community before any submission. A lost
    // response leaves the claim in place for reconciliation, never a duplicate.
    await saveRecord(env,key,{status:'submitting',startedAt:new Date().toISOString()});
    const response=await fetch('https://oauth.reddit.com/api/submit',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
      headers:{Authorization:'Bearer '+token.access_token,'User-Agent':agent,'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({api_type:'json',kind:'self',sr:subreddit,title,text:body,flair_id:flair,resubmit:'false'}),
    });
    const output=await response.json().catch(()=>null);
    const permalink=output?.json?.data?.url;
    if (!response.ok||!Array.isArray(output?.json?.errors)||output.json.errors.length||
        typeof permalink!=='string'||!/^https:\/\/(?:www\.)?reddit\.com\/r\/[\w]+\/comments\//i.test(permalink)) {
      await saveRecord(env,key,{status:'needs_review',at:new Date().toISOString(),httpStatus:response.status});
      return {status:'needs_review',subreddit,httpStatus:response.status};
    }
    await saveRecord(env,key,{status:'submitted',url:permalink,at:new Date().toISOString(),nextAt:new Date(Date.now()+interval).toISOString()});
    return {status:'submitted',subreddit};
  }
  return {status:'idle'};
}
