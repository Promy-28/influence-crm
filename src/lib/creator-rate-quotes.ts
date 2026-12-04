import {unquotedText} from './promy-bot/mail-analysis.ts';

const currency = '(?:US\\$|CA\\$|A\\$|[$€£]|USD|CAD|AUD|EUR|GBP)';
const amount = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';
const price = new RegExp('(' + currency + ')\\s*(' + amount + ')(?!\\d|[.,]\\d)|\\b(' + amount + ')\\s*(USD|CAD|AUD|EUR|GBP)\\b', 'gi');

export type QuoteScope = '43 клипа' | 'За ролик' | 'Пакет' | 'Публикация / права' | 'Уточнить объём';

export function creatorRateQuotes(body: string) {
  const original = unquotedText({body:{text:body.split(/\s*>\s*(?:On\b|From:)/i)[0]}})
    .split(/\bOn [A-Z][a-z]{2} [0-9][\s\S]{0,160}\bwrote:/i)[0];
  const quotes: {value: number; code: string; scope: QuoteScope; qualifier: string; evidence: string; refersToFullSet: boolean}[] = [];
  for (const block of original.split(/\n\s*\n/)) {
    for (const line of block.split(/\n(?=(?:[-•] |\d+ ?(?:[-–] ?\d+ )?videos? *[:=]))/i)) {
      const evidence = line.replace(/\s+/g,' ').trim();
      for (const match of evidence.matchAll(price)) {
        const offset = match.index;
        const before = evidence.slice(Math.max(0, offset - 170), offset);
        const after = evidence.slice(offset + match[0].length, offset + match[0].length + 90);
        const opening = before.split(/[.!?]\s+/).at(-1) || '';
        const proposal = /\b(?:meet (?:me|you)(?: halfway)? at|would)$/.test(opening.trim().toLowerCase()) && /\b(?:for|work within)\b/i.test(after.slice(0,55));
        if (/\b(?:don['’]t remember putting|initially discussed|rate mentioned|earn(?:s|ings)?(?: from)?|products? cost)\s*$/i.test(opening) || /^\s*(?:is cutting it|for the full set is below|doesn['’]t work|offer\b|initially discussed|rate mentioned)/i.test(after)) continue;
        if (!proposal && /^[^.!?]*\?/.test(after) && !/(?:my|our)\b[^.?!]{0,60}\b(?:rate|minimum|fee)\b/i.test(opening)) continue;
        if (!proposal && !/\b(?:rate|rates|charge|fee|quoted?|total|minimum|starting|starts?|range|less than|for \d+|for this deliverable|full set|paid test|ads usage|probably)\b|[:=]\s*$/i.test(opening) && !/^\s*(?:USD|CAD|AUD|EUR|GBP)?\s*(?:rate|would be reasonable)\b/i.test(after) &&
            !/^\s*(?:-?per|for|\/|a video)\b/i.test(after) && evidence!==match[0]) continue;
        if (/\b(?:your|platform|typical)\s+(?:rates?|budget)\b[^.?!]{0,60}$/i.test(before) &&
            !/\b(?:my|our)\b[^.?!]{0,70}\b(?:rate|fee|minimum)\b/i.test(before)) continue;
        const token = (match[1] || match[4]).toUpperCase();
        const code = ({'$':'$','US$':'USD','CA$':'CAD','A$':'AUD','€':'EUR','£':'GBP'} as Record<string,string>)[token] || token;
        const value = Number((match[2] || match[3]).replace(/,/g,''));
        if (!Number.isFinite(value) || value <= 0) continue;
        const nearby = before.slice(-90) + ' ' + after;
        const refersToFullSet = /\b(?:(?:full|complete|entire|whole)\s+(?:set|package|batch)|all\s+(?:the\s+)?(?:clips|deliverables))\b/i.test(opening + ' ' + after.split(/[.!?]/)[0]);
        let scope: QuoteScope = 'Уточнить объём';
        if (/\b(?:43\s+(?:(?:short|raw)\s+)*(?:video\s+)?clips?)\b/i.test(opening + after.split(/[.!?]/)[0])) scope = '43 клипа';
        else if (/\b(?:perpetual usage|full buyout|ads usage|posted on (?:my|her|our) (?:own )?(?:account|socials))\b/i.test(nearby)) scope = 'Публикация / права';
        else if (/^\s*(?:-?per|a|for (?:one|1))[\s-]+(?:(?:short-form|ugc)\s+)*video\b/i.test(after)) scope = 'За ролик';
        else if (/\b(?:full set|full package|complete package)\b/i.test(nearby) || /^\s*for\s+[2-9]\d*\b/i.test(after) || /\b(?:\d+\s+videos?\s*[:=]|package\b|deliverable\b)/i.test(before)) scope = 'Пакет';
        const qualifier = /\b(?:starting|starts?|minimum|less than)\b/i.test(before.slice(-60)) ? 'От' : 'Названо';
        quotes.push({value, code, scope, qualifier, refersToFullSet, evidence: evidence.slice(Math.max(0,offset-100),offset+150)});
      }
    }
  }
  return quotes;
}

type BriefEmail = {
  thread_id?:string; eaccount?:string; ue_type:number|string;
  timestamp_email?:string; timestamp_created:string;
  body?:{text?:string;html?:string};
};

export function latestSentBriefScope(reply: BriefEmail, messages: BriefEmail[]): QuoteScope | undefined {
  if (!reply.thread_id || !reply.eaccount) return;
  const time = (email: BriefEmail) => Date.parse(email.timestamp_email || email.timestamp_created);
  const earlier = messages.filter(email=>email.thread_id===reply.thread_id &&
    email.eaccount===reply.eaccount && [1,3].includes(Number(email.ue_type)) && time(email)<time(reply))
    .sort((a,b)=>time(b)-time(a));
  for (const email of earlier) {
    const raw = email.body?.text || email.body?.html || '';
    const text = unquotedText(email).replace(/\s+/g,' ');
    if (/\b43\s+(?:(?:short|raw|video)\s+)*clips?\b/i.test(text)) return '43 клипа';
    if (/\bbrief\b/i.test(text) && /docs\.google\.com\/document\/d\//i.test(text)) {
      if (/docs\.google\.com\/document\/d\/1ozhQIqw8FLqMhJjcSjQhdUcLrOrb-3ozjNGcpmH3BAE\b/.test(text)) return '43 клипа';
      return 'Пакет';
    }
    if (/\b(?:\d+|one|three)\s+(?:(?:short|raw|video|full|edited)\s+)*(?:clips?|videos?|hooks?)\b/i.test(text) &&
        /\b(?:full set|full package|deliverables?|scope|only|just|instead)\b/i.test(text)) return 'Пакет';
    if (!email.body?.text && /\bbrief\b/i.test(text) && /\bhref=["']https:\/\/docs\.google\.com\/document\/d\//i.test(raw)) return 'Пакет';
  }
}
