import 'server-only';
import {unstable_cache} from 'next/cache';
import {db} from '@/lib/db';
import {creatorRateQuotes,latestSentBriefScope,type QuoteScope} from './creator-rate-quotes';
import {GREEN_ID,RED_ID} from './campaign-context';
import {inst} from './instantly';
import {getSettings} from './settings';

export type RateSource = 'apify' | 'reddit';
export const rateSourceLabel = {apify:'Apify',reddit:'Reddit / форма'};
export function rateSource(value: unknown): RateSource | undefined {
  return value==='apify'||value==='reddit' ? value : undefined;
}
type Creator = {id:string;email:string|null;first_name:string|null;inst_campaign_id:string|null};
type Incoming = {
  id:string; campaign_id:string; thread_id?:string; eaccount?:string; lead?:string; from_address_email?:string;
  timestamp_email?:string; timestamp_created:string; ue_type:number|string; is_auto_reply?:number|string;
  body?:{text?:string;html?:string}; from_address_json?:{name?:string}[];
};

async function readRateEmails(query: URLSearchParams, key: string) {
  const items: Incoming[] = [];
  const cursors = new Set<string>();
  for (;;) {
    const page = await inst<{items:Incoming[];next_starting_after?:string}>('/api/v2/emails?'+query,{},key);
    if (!Array.isArray(page.items)) throw Error('Instantly did not return email rows');
    items.push(...page.items);
    const next = page.next_starting_after;
    if (!next) return items;
    if (cursors.has(next)) throw Error('Instantly returned a repeated cursor');
    cursors.add(next);
    query.set('starting_after',next);
  }
}

function campaignReplies(campaign: string, key: string) {
  return readRateEmails(new URLSearchParams({campaign_id:campaign,mode:'emode_all',email_type:'received',preview_only:'false',limit:'100'}),key);
}

const loadRateHistory = unstable_cache(async () => {
  const creators: Creator[] = [];
  for (let start = 0; ; start += 1000) {
    const {data} = await db.from('creators').select('id,email,first_name,inst_campaign_id')
      .eq('source','apify').order('id').range(start,start+999).throwOnError();
    creators.push(...data);
    if (data.length < 1000) break;
  }
  const campaigns = new Map<string,RateSource>();
  for (const c of creators) if (c.inst_campaign_id) campaigns.set(c.inst_campaign_id,'apify');
  campaigns.set(GREEN_ID,'reddit');
  campaigns.set(RED_ID,'reddit');
  const settings = await getSettings();
  if (!settings.instantly_key) throw Error('Instantly is not configured');
  const inboxes = await Promise.all(Array.from(campaigns,async ([id,source]) => ({id,source,emails:await campaignReplies(id,settings.instantly_key)})));
  const creatorByEmail = new Map(creators.flatMap(c=>c.email?.trim() ? [[c.email.trim().toLowerCase(),c] as const] : []));
  const seen = new Set<string>();
  let inbound = 0;
  const candidates = inboxes.flatMap(({id,source,emails}) => emails.flatMap(email => {
    if (email.campaign_id!==id || Number(email.ue_type)!==2 || Number(email.is_auto_reply)===1) return [];
    const address = (email.lead || email.from_address_email || '').trim().toLowerCase();
    const date = email.timestamp_email || email.timestamp_created;
    const body = email.body?.text || email.body?.html || '';
    if (!address.includes('@') || !Number.isFinite(Date.parse(date))) return [];
    inbound++;
    const creator = source==='apify' ? creatorByEmail.get(address) : undefined;
    const name = creator?.first_name || email.from_address_json?.[0]?.name || address;
    const url = '/inbox?source='+source+'&'+(creator?'c='+encodeURIComponent(creator.id):email.thread_id?'thread='+encodeURIComponent(email.thread_id):'email='+encodeURIComponent(address));
    return creatorRateQuotes(body).map((quote,index) => ({quote,index,email,address,date,name,source,url}));
  }));
  const threads = new Map<string,Incoming[]>();
  const rows = [] as Array<(typeof candidates)[number]['quote'] & {scope:QuoteScope; id:string; date:string; source:RateSource; email:string; name:string; url:string}>;
  for (const {quote,index,email,address,date,name,source,url} of candidates) {
    let scope = quote.scope;
    if ((scope==='Пакет'||scope==='Уточнить объём') && quote.refersToFullSet && email.thread_id && email.eaccount &&
        !/\b(?:\d+|one|three)\s+(?:(?:full|edited|raw|short|separate)\s+)*(?:clips?|videos?|hooks?|bod(?:y|ies))\b/i.test(quote.evidence)) {
      const thread = email.thread_id;
      try {
        if (!threads.has(thread)) threads.set(thread,await readRateEmails(new URLSearchParams({search:'thread:'+thread,mode:'emode_all',preview_only:'false',limit:'100'}),settings.instantly_key));
        scope = latestSentBriefScope(email,threads.get(thread)!) || scope;
      } catch {
        // Keep the original package classification if Instantly cannot verify the thread.
        threads.set(thread,[]);
      }
    }
    const key = JSON.stringify([source,address,email.id,quote.code,quote.value,scope]);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({...quote,scope,id:email.id+':'+index,date,source,email:address,name,url});
  }
  return {rows:rows.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)),scannedAt:new Date().toISOString(),inbound};
},['creator-rate-history-instantly-v2'],{revalidate:300});

export async function creatorRates(since?:string,source?:RateSource) {
  const history = await loadRateHistory();
  return {...history,rows:history.rows.filter(row=>(!source||row.source===source)&&(!since||Date.parse(row.date)>=Date.parse(since)))};
}
