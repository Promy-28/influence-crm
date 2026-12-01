import {notFound} from 'next/navigation';
import {requireSession} from '@/lib/db';
import RedditFarm from '@/components/RedditFarm';
import ThreadsDailyBatch from '@/components/ThreadsDailyBatch';
const sections=[['posting','Постинг','Планы публикаций, черновики и очередь постов.'],['warmup','Прогрев','Аккаунты, этапы прогрева и история активности.'],['comments','Комментарии','Обсуждения, предложения ответов и очередь комментариев.']];
export default async function SocialWorkspace({params,searchParams}:{params:Promise<{platform:string}>;searchParams:Promise<{tab?:string}>}){
 await requireSession();const {platform}=await params;if(!['threads','reddit'].includes(platform))notFound();
 const sp=await searchParams,selected=sections.find(([id])=>id===sp.tab)||sections[0],name=platform==='threads'?'Threads':'Reddit';
 return <div className="hub-stack"><header className="hub-heading"><div><h1>{name}</h1><p className="sub">Постинг, прогрев аккаунтов и комментарии · отдельный рабочий раздел.</p></div><span className="tag">{platform==='reddit'?'FARM · серверный API':selected[0]==='posting'?'FARM · ежедневная партия':'Заготовка'}</span></header><nav className="tabs" aria-label={'Разделы '+name}>{sections.map(([id,label])=><a className={'tab '+(selected[0]===id?'on':'')} aria-current={selected[0]===id?'page':undefined} href={'/social/'+platform+'?tab='+id} key={id}>{label}</a>)}</nav>{platform==='reddit'?<RedditFarm tab={selected[0]}/>:selected[0]==='posting'?<ThreadsDailyBatch/>:<section className="panel hub-section"><h2>{selected[1]} · {name}</h2><p>{selected[2]}</p><div className="hub-empty">Интеграция пока не подключена. Здесь появятся аккаунты и задачи {name}.</div></section>}<p className="muted hub-small">Threads и Reddit ведутся отдельно. «Reddit / форма» сверху — база креаторов для email-аутрича; «Reddit · постинг» — работа с аккаунтами и контентом.</p></div>;
}
