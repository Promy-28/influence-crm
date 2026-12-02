'use client';
import {useEffect,useState} from 'react';
import {postStates} from '@/lib/farm-contract';
import './reddit-farm.css';
type Post={external_id:string;day:string;handle:string;text:string;state:string;error:string|null;source_url:string|null};
type Batch={day:string;state:string;queries:string[]|null;note:string|null;sources:number;posts:Post[]};
const states:Record<string,string>={...postStates,prepared:'Подготовлен',skipped:'Пропущен',sending:'Отправляется'};
const batchStates:Record<string,string>={collecting:'Сбор источников',writing:'Написание',submitting:'Отправка в FARM',done:'Готово'};
const didText:Record<string,string>={collect_started:'сбор запущен',collecting:'сбор ещё идёт',collected:'источники собраны',written:'тексты написаны',done:'партия готова',leased:'шаг уже выполняется',disabled:'партия выключена',idle:'ещё не время'};
const didLabel=(d:string)=>d.startsWith('submitted:')?'отправлено в FARM: '+d.slice(10):didText[d]||d;
async function api(body?:unknown){const r=await fetch('/api/content/batch',body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Нужно снова войти в хаб');const j=await r.json();if(!r.ok)throw Error(j.error);return j;}
export default function ThreadsDailyBatch(){
 const [batches,setBatches]=useState<Batch[]|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function load(){try{setBatches((await api()).batches);}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить партии');}}
 useEffect(()=>{void load();},[]);
 async function build(){
  if(!window.confirm('Собрать партию сейчас? Тексты уйдут в FARM на одобрение, ничего не публикуется без человека.'))return;
  setBusy(true);setError('');setMessage('');
  try{const r=await api({action:'build_now',confirmed:true});setMessage('День '+r.day+' · '+didLabel(r.did));await load();}catch(e){setError(e instanceof Error?e.message:'Не удалось собрать партию');}finally{setBusy(false);}
 }
 return <section className="panel farm-section"><h2>Ежедневная партия Threads</h2>
 <p className="muted">Один пост на аккаунт в день. Тексты уходят в FARM и ждут одобрения человеком: <a href="https://farm.promy.io/approvals" target="_blank" rel="noreferrer">farm.promy.io/approvals ↗</a></p>
 <p><button className="btn" disabled={busy} onClick={()=>void build()}>{busy?'Выполняется…':'Собрать партию сейчас'}</button></p>
 {message&&<p role="status">{message}</p>}
 {error&&<div role="alert" className="farm-warning">{error}</div>}
 {batches&&!batches.length&&<p>Партий пока нет.</p>}
 {batches?.map(b=><article className="farm-post" key={b.day}><strong>{b.day}</strong> <span className="tag">{batchStates[b.state]||b.state}</span>
  <p>Запросы: {b.queries?.length?b.queries.join(' · '):'—'} · источников: {b.sources}</p>
  {b.note&&<p className="muted">Примечание: {b.note}</p>}
  {!!b.posts.length&&<div className="farm-table"><table><thead><tr><th>Аккаунт</th><th>Текст</th><th>Источник</th><th>Статус</th></tr></thead><tbody>{b.posts.map(p=><tr key={p.external_id}><td>{p.handle}</td><td className="farm-pre">{p.text||'—'}</td><td>{p.source_url&&/^https:\/\//.test(p.source_url)?<a href={p.source_url} target="_blank" rel="noreferrer">Открыть ↗</a>:'—'}</td><td>{states[p.state]||p.state}{p.error&&<p className="muted">{p.error}</p>}</td></tr>)}</tbody></table></div>}
 </article>)}
 </section>;
}
