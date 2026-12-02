export const QUERY_GROUPS:Record<string,string[]>={
 ugc:['ugc','ugc creator','ugc creators','ugc community','user generated content','ugc beginner','ugc portfolio','ugc rates','ugc pricing','paid ugc','ugc platforms','ugc apps','ugc jobs','ugc opportunities'],
 brand_deals:['brand deals','paid collaborations','paid partnership','brand outreach','pitching brands','creator rates','usage rights','whitelisting','exclusivity','raw footage','revisions','net 30','net 60','late payments','lowball offers','gifted collaboration','affiliate vs paid'],
 creator_life:['content creator','creator life','creator burnout','creator income','freelance creator','content workflow','filming setup','content batching','creative block'],
 platforms:['Instagram Reels','TikTok creator','YouTube Shorts','Threads creators','Pinterest creators','creator monetization','platform payouts'],
 adjacent:['faceless content','faceless YouTube','faceless Pinterest','digital products','digital downloads','clipping','video editing','CapCut','creator tools','PR packages','beauty PR','brand events','affiliate marketing','live shopping','TikTok Shop'],
 russian:['UGC-креатор','создание контента','сотрудничество с брендами','оплата за контент','ставки UGC','права на использование','поиск заказов','портфолио креатора','выгорание','PR-рассылки','партнёрские программы'],
};
const RECENT_DAYS=3;
const DAY_MS=86400000;
export function targetDay(now:Date):string{
 return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
const dayNumber=(day:string)=>Math.floor(Date.parse(day+'T00:00:00Z')/DAY_MS);
export function pickQueries(day:string,recent:{day:string;query:string}[],count=4):string[]{
 const n=dayNumber(day),groups=Object.values(QUERY_GROUPS);
 const rotated=groups.map((_,i)=>groups[(n+i)%groups.length]);
 const order:string[]=[];
 const rounds=Math.max(...groups.map(g=>g.length));
 for(let r=0;r<rounds;r++)for(const g of rotated)if(r<g.length)order.push(g[(n+r)%g.length]);
 const unique=[...new Set(order)];
 const used=new Set(recent.filter(x=>{const d=n-dayNumber(x.day);return d>=0&&d<RECENT_DAYS;}).map(x=>x.query));
 const fresh=unique.filter(q=>!used.has(q)),stale=unique.filter(q=>used.has(q));
 return [...fresh,...stale].slice(0,count);
}
