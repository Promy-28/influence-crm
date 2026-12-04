import {apifyCreatorRates} from '@/lib/creator-rates-server';
import {requireSession} from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function RatesPage({searchParams}:{searchParams:Promise<{period?:string}>}) {
  await requireSession();
  const weekly = (await searchParams).period === 'week';
  const rows = await apifyCreatorRates(weekly ? new Date(Date.now()-7*86400000).toISOString() : undefined);
  const creators = new Set(rows.map(row => row.creatorId)).size;
  const fullSet = new Set(rows.filter(row => row.scope === '43 клипа').map(row => row.creatorId)).size;
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    if (row.scope !== 'За ролик' && row.scope !== '43 клипа') continue;
    const key = row.scope + ' · ' + row.code;
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key,group);
  }
  const date = new Intl.DateTimeFormat('ru-RU',{timeZone:'America/New_York',dateStyle:'medium'});
  return <main>
    <h1>Цены · Apify</h1>
    <p>Ставки из входящих писем появляются после синхронизации почты. Суммы в цитатах исключаются. Проверь контекст письма перед использованием ставки.</p>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}>
      <a className="btn" aria-current={weekly ? undefined : 'page'} href="/rates">Всё время</a>
      <a className="btn" aria-current={weekly ? 'page' : undefined} href="/rates?period=week">Последние 7 дней</a>
      <a className="btn" href={'/api/rates/export'+(weekly?'?period=week':'')}>Скачать CSV</a>
    </div>
    <p><strong>{creators}</strong> креаторов назвали ставки · <strong>{fullSet}</strong> указали цену за 43 клипа</p>
    {groups.size>0 && <ul>{Array.from(groups,([group,quotes])=>{
      const values = quotes.map(quote=>quote.value).sort((a,b)=>a-b);
      const median = (values[Math.floor((values.length-1)/2)] + values[Math.floor(values.length/2)])/2;
      return <li key={group}>{group} · {quotes.length} ставок · медиана {median.toLocaleString('ru-RU')} · {values[0]}–{values.at(-1)}</li>;
    })}</ul>}
    {rows.length===0 ? <p>За этот период ставок ещё нет.</p> : <div style={{overflowX:'auto'}}>
      <table><thead><tr><th>Получено</th><th>Креатор</th><th>Ставка</th><th>Объём</th><th>Фрагмент письма</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}>
        <td>{date.format(new Date(row.date))}</td>
        <td><a href={'/creators/'+row.creatorId}>{row.name}</a></td>
        <td>{row.qualifier==='От'?'от ':''}{row.value.toLocaleString('ru-RU')} {row.code}</td>
        <td>{row.scope}</td><td>{row.evidence}</td>
      </tr>)}</tbody></table>
    </div>}
  </main>;
}
