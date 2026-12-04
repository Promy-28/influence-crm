import {all,db} from '@/lib/db';
import {decodeRecord} from '@/lib/promy-bot/store';

const zone='America/New_York';
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const offsetFormat=new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'longOffset'});
const clock=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,hour:'2-digit',minute:'2-digit'});

function midnight(day:string){
 const utc=Date.parse(day+'T00:00:00Z');
 const offset=offsetFormat.formatToParts(new Date(utc+6*3600000)).find(p=>p.type==='timeZoneName')?.value.replace('GMT','')||'+00:00';
 return new Date(day+'T00:00:00'+offset).toISOString();
}

export default async function DailyReport(){
 const day=dateFormat.format(new Date());
 const start=midnight(day);
 const [drafts,reviews,posts]=await Promise.all([
  all<any>((from,to)=>db.from('promy_bot_records').select('value').like('id','draft:%').gte('updated_at',start).order('id').range(from,to).throwOnError()),
  db.from('creator_cloud_jobs').select('id:creator_id',{count:'exact',head:true}).eq('status','completed').gte('updated_at',start).throwOnError(),
  db.from('content_posts').select('state').eq('day',day).throwOnError(),
 ]);
 const mail=drafts.map(r=>decodeRecord(r.value));
 const outbound=mail.filter(d=>d.status==='sent'&&typeof d.sentAt==='string'&&d.sentAt>=start).sort((a,b)=>b.sentAt.localeCompare(a.sentAt));
 const reminders=outbound.filter(d=>d.kind==='followup');
 const metrics=[
  ['Видеопроверки Reddit завершены',reviews.count??0],
  ['Ответы отправлены из хаба',outbound.length-reminders.length],
  ['Фолоуапы отправлены из хаба',reminders.length],
  ['Из них автоматически',reminders.filter(d=>d.sentAutomatically).length],
  ['Фолоуапы без подтверждения отправки',mail.filter(d=>d.kind==='followup'&&d.status==='uncertain').length],
  ['Посты Threads на согласовании',posts.data?.filter((p:any)=>p.state==='awaiting_approval').length??0],
 ];
 return <div className="hub-stack">
  <header className="hub-heading"><div><h1>Отчёт за день</h1><p className="sub">{day} · Нью-Йорк · письма, отправленные из хаба</p></div></header>
  <div className="panel tw"><table className="t"><thead><tr><th>За сегодня</th><th>Количество</th></tr></thead><tbody>{metrics.map(([label,value])=><tr key={label}><td>{label}</td><td>{value}</td></tr>)}</tbody></table></div>
  <div className="panel tw"><table className="t"><thead><tr><th>Время</th><th>Кому</th><th>Действие</th></tr></thead><tbody>{outbound.map(d=><tr key={d.id}><td>{clock.format(new Date(d.sentAt))}</td><td>{d.recipient}</td><td>{d.kind==='followup'?(d.sentAutomatically?'Автофолоуап':'Фолоуап'):'Ответ'}</td></tr>)}</tbody></table>{!outbound.length&&<div className="hub-empty">Сегодня хаб ещё не отправил ни одного письма.</div>}</div>
 </div>;
}
