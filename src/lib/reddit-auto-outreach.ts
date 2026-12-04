import 'server-only';
import {all,db} from './db';
import {GREEN_ID} from './campaign-context';
import {addApprovedCreator,creatorImportProvider} from './creator-import-server';
import {approvalToken} from './hub-outreach';
import {creatorCampaigns} from './hub-data';
import {reviewFingerprint,validFormEmail} from './reddit-intake';
import {environment,loadRecord,saveRecord} from './promy-bot/store';

export async function runRedditAutoOutreach(){
  const {data:setting}=await db.from('settings').select('value').eq('key','reddit_auto_outreach').maybeSingle().throwOnError();
  if(setting?.value!==true)return {enabled:false};
  const env=environment();
  const key='_reddit_auto_outreach_progress';
  const state=await loadRecord(env,key)||{};
  if(Date.parse(state.leaseUntil||'')>Date.now())return {enabled:true,busy:true};
  state.leaseUntil=new Date(Date.now()+120000).toISOString();
  await saveRecord(env,key,state);
  try{
    const provider=await creatorImportProvider();
    const campaign=await provider('/campaigns/'+GREEN_ID);
    if(campaign.id!==GREEN_ID||![1,3].includes(Number(campaign.status)))return {enabled:true,blocked:'campaign_status'};
    if(state.activationPending&&Number(campaign.status)===3){
      await provider('/campaigns/'+GREEN_ID+'/activate',{});
      const current=await provider('/campaigns/'+GREEN_ID);
      if(Number(current.status)!==1)return {enabled:true,blocked:'campaign_activation'};
    }
    state.activationPending=false;
    const [directory,membership]=await Promise.all([
      all<any>((from,to)=>db.from('reddit_creator_directory').select('*').eq('review_pending',false).is('outreach_state',null)
        .in('payload->assessment->>decision',['great','maybe']).order('id').range(from,to).throwOnError()),
      creatorCampaigns(),
    ]);
    const candidates=directory.filter(row=>{
      const a=row.payload?.assessment;
      return a?.videoReviewed===true&&a.audioReviewed===true&&row.owner_rating!=='no'&&
        validFormEmail(row.email)&&!membership.has(row.email.toLowerCase());
    });
    const candidate=candidates.find(row=>row.id>String(state.cursor||''))||candidates[0];
    if(!candidate)return {enabled:true,candidates:0};
    state.cursor=candidate.id;
    const at=String(Date.now());
    const fingerprint=reviewFingerprint(candidate);
    await addApprovedCreator(candidate.id,GREEN_ID,at,approvalToken(candidate.id,candidate.email,GREEN_ID,at,fingerprint),'Reddit · авторассылка',fingerprint);
    const {data:result}=await db.from('reddit_creator_directory').select('outreach_state').eq('id',candidate.id).single().throwOnError();
    const status=result.outreach_state?.status||'protected';
    if(['imported','accepted'].includes(status)&&Number(campaign.status)===3){
      state.activationPending=true;
    }
    return {enabled:true,candidates:candidates.length,status,activationPending:state.activationPending};
  }finally{
    state.leaseUntil=null;
    await saveRecord(env,key,state);
  }
}
