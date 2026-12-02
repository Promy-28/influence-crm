import type {Candidate} from './sources.ts';
import type {Draft} from './writer.ts';
import {isNearRepeat,normalize} from './text.ts';

export type HistoryPost={accountId:string;day:string;text:string;sourceUrl:string|null};
export type Slot={accountId:string;handle:string};

const MS_PER_DAY=864e5;
const SOURCE_DAYS=90;
const IDEA_DAYS=30;
const AUTHOR_CAP=2;
const dayMs=(d:string)=>Date.parse(`${d}T00:00:00Z`);

export function assign(day:string,slots:Slot[],drafts:Draft[],cands:Candidate[],history:HistoryPost[]):{assigned:{slot:Slot;draft:Draft}[];skipped:{slot:Slot;reason:string}[]}{
 const today=dayMs(day);
 const age=(p:HistoryPost)=>Math.round((today-dayMs(p.day))/MS_PER_DAY);
 const authorOf=new Map(cands.map(c=>[c.url,c.author]));
 const usedSources=new Set(history.filter(p=>p.sourceUrl&&age(p)<SOURCE_DAYS).map(p=>p.sourceUrl));
 const pool:Draft[]=[];
 const authorCount=new Map<string,number>();
 for(const d of drafts){
  if(!authorOf.has(d.sourceUrl)||usedSources.has(d.sourceUrl))continue;
  if(pool.some(k=>isNearRepeat(k.text,d.text)))continue;
  const author=authorOf.get(d.sourceUrl)??'';
  if(author){
   const n=authorCount.get(author)??0;
   if(n>=AUTHOR_CAP)continue;
   authorCount.set(author,n+1);
  }
  pool.push(d);
 }
 const assigned:{slot:Slot;draft:Draft}[]=[];
 const skipped:{slot:Slot;reason:string}[]=[];
 for(const slot of slots){
  const own=history.filter(p=>p.accountId===slot.accountId);
  const recent=own.filter(p=>age(p)<IDEA_DAYS);
  const seen=new Set(own.map(p=>normalize(p.text)));
  const i=pool.findIndex(d=>!seen.has(normalize(d.text))&&!recent.some(p=>isNearRepeat(p.text,d.text)));
  if(i<0){skipped.push({slot,reason:'not enough unique material'});continue;}
  assigned.push({slot,draft:pool.splice(i,1)[0]});
 }
 return {assigned,skipped};
}
