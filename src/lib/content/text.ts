export function normalize(s:string):string{
 return s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
}
function trigrams(s:string):Set<string>{
 const out=new Set<string>();
 for(let i=0;i+3<=s.length;i++)out.add(s.slice(i,i+3));
 return out;
}
export function similarity(a:string,b:string):number{
 const x=normalize(a),y=normalize(b);
 if(x.length<3||y.length<3)return x===y?1:0;
 const p=trigrams(x),q=trigrams(y);
 let both=0;
 for(const t of p)if(q.has(t))both++;
 return both/(p.size+q.size-both);
}
export function isNearRepeat(a:string,b:string):boolean{return similarity(a,b)>=0.6;}
const MONEY=String.raw`(?:[$€£]\s?\d[\d,.]*\s?k?|\d[\d,.]*\s?(?:k|usd|dollars?|bucks)\b)`;
const MONEY_OR_BIG=String.raw`(?:${MONEY}|\d{3,}[\d,.]*)`;
const PROMISE=/🧵|👇|\b(?:steps?|thread|tips|takeaways?|points?|examples?|details|more|list|breakdown)\s+(?:are\s+)?below\b|\bpart\s*(?:\d|one|two|three|four|five)\b|continued\s+below|to be continued|\(\d+\s*\/\s*\d+\)|here are \d+|here['’]?s (?:what|how)\b|stay tuned|more in the comments/i;
const EARNING_VERB=new RegExp(String.raw`\b(?:i|i['’]ve|we|he|she|they|creators?|people)\s+(?:just\s+|only\s+|now\s+)?(?:made|make|makes|earn|earned|earns|charge|charged|charges|pulled|bank|banked)\b[^.?!\n]{0,20}?${MONEY}`,'i');
const EARNING_RATE=new RegExp(String.raw`${MONEY_OR_BIG}\s*(?:per|a|an|each|/)\s*(?:video|post|reel|month|mo|day|week|year|yr)\b`,'i');
const PROMOTION=/\blaunch(?:ing|es)? soon\b|\bwait-?list\b|\bsign[- ]?up\b|\blink in (?:the |my |our )?(?:comments?|description|profile|first reply|replies)\b|\buse (?:my |our |the )?(?:promo |discount |coupon )?code\b|\bgive-?aways?\b|\bdms? (?:me )?for\b|\bcheck out (?:our|my)\b/i;
export function threadsTextProblem(s:string):string|null{
 if(!s.trim())return 'text is empty';
 if([...s].length>500)return 'text is longer than 500 characters';
 if(/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|io|co|net|org|ly|me|app|shop|store|xyz)\b|link in (my )?bio|\bdm me\b/i.test(s))return 'text has a link or a link/DM call';
 if(/(^|[^\w])@\w/.test(s))return 'text has an @mention';
 if(PROMISE.test(s))return 'text has a dangling promise';
 if(PROMOTION.test(s))return 'text has promotion';
 if(EARNING_VERB.test(s)||EARNING_RATE.test(s))return 'text has an earning claim with a number';
 return null;
}
