import {unquotedText} from './promy-bot/mail-analysis.ts';

const currency = '(?:US\\$|CA\\$|A\\$|[$€£]|USD|CAD|AUD|EUR|GBP)';
const amount = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';
const price = new RegExp('(' + currency + ')\\s*(' + amount + ')(?!\\d|[.,]\\d)|\\b(' + amount + ')\\s*(USD|CAD|AUD|EUR|GBP)\\b', 'gi');

export type QuoteScope = '43 клипа' | 'За ролик' | 'Пакет' | 'Публикация / права' | 'Уточнить объём';

export function creatorRateQuotes(body: string) {
  const original = unquotedText({body:{text:body.split(/\s*>\s*(?:On\b|From:)/i)[0]}});
  const quotes: {value: number; code: string; scope: QuoteScope; qualifier: string; evidence: string}[] = [];
  for (const block of original.split(/\n\s*\n/)) {
    for (const line of block.split(/\n(?=(?:[-•] |\d+ ?(?:[-–] ?\d+ )?videos? *[:=]))/i)) {
      const evidence = line.replace(/\s+/g,' ').trim();
      for (const match of evidence.matchAll(price)) {
        const offset = match.index;
        const before = evidence.slice(Math.max(0, offset - 170), offset);
        const after = evidence.slice(offset + match[0].length, offset + match[0].length + 90);
        const opening = before.split(/[.!?]\s+/).at(-1) || '';
        if (/^[^.!?]*\?/.test(after) && !/(?:my|our)\b[^.?!]{0,60}\b(?:rate|minimum|fee)\b/i.test(opening)) continue;
        if (!/\b(?:rate|rates|charge|fee|quote|total|minimum|budget|starting|starts?|range|less than|for \d+|for this deliverable|full set|paid test|ads usage)\b|[:=]\s*$/i.test(before) &&
            !/^\s*(?:per|for|\/|a video)\b/i.test(after) && evidence!==match[0]) continue;
        if (/\b(?:your|platform|typical)\s+(?:rates?|budget)\b[^.?!]{0,60}$/i.test(before) &&
            !/\b(?:my|our)\b[^.?!]{0,70}\b(?:rate|fee|minimum)\b/i.test(before)) continue;
        const token = (match[1] || match[4]).toUpperCase();
        const code = ({'$':'$','US$':'USD','CA$':'CAD','A$':'AUD','€':'EUR','£':'GBP'} as Record<string,string>)[token] || token;
        const value = Number((match[2] || match[3]).replace(/,/g,''));
        if (!Number.isFinite(value) || value <= 0) continue;
        const nearby = before.slice(-90) + ' ' + after;
        const opening = before.split(/[.!?]\s+/).at(-1) || '';
        let scope: QuoteScope = 'Уточнить объём';
        if (/\b(?:43\s+(?:(?:short|raw)\s+)*clips?|full set)\b/i.test(opening + after.split(/[.!?]/)[0])) scope = '43 клипа';
        else if (/\b(?:perpetual usage|full buyout|ads usage|posted on (?:my|her|our) (?:own )?(?:account|socials))\b/i.test(nearby)) scope = 'Публикация / права';
        else if (/^\s*(?:per|a|for (?:one|1))\s+(?:(?:short-form|ugc)\s+)*video\b/i.test(after)) scope = 'За ролик';
        else if (/^\s*for\s+[2-9]\d*\b/i.test(after) || /\b(?:\d+\s+videos?\s*[:=]|package\b|deliverable\b)/i.test(before)) scope = 'Пакет';
        const qualifier = /\b(?:starting|starts?|minimum|less than)\b/i.test(before.slice(-60)) ? 'От' : 'Названо';
        quotes.push({value, code, scope, qualifier, evidence: evidence.slice(Math.max(0,offset-100),offset+150)});
      }
    }
  }
  return quotes;
}
