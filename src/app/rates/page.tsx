import {creatorRates,rateSource,rateSourceLabel,type RateSource} from '@/lib/creator-rates-server';
import {requireSession} from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function RatesPage({searchParams}:{searchParams:Promise<{period?:string;source?:string;scope?:string}>}) {
  await requireSession();
  const parameters = await searchParams;
  const weekly = parameters.period === 'week';
  const source = rateSource(parameters.source);
  const onlyClipSet = parameters.scope === '43';
  const query = (week: boolean, selected?: RateSource, clips = onlyClipSet) => {
    const params = new URLSearchParams();
    if (week) params.set('period','week');
    if (selected) params.set('source',selected);
    if (clips) params.set('scope','43');
    return params.size ? '?'+params : '';
  };
  const {rows,inbound,scannedAt} = await creatorRates(weekly ? new Date(Date.now()-7*86400000).toISOString() : undefined,source);
  const creators = new Set(rows.map(row => row.email)).size;
  const fullSet = new Set(rows.filter(row => row.scope === '43 клипа').map(row => row.email)).size;
  const visibleRows = onlyClipSet ? rows.filter(row=>row.scope==='43 клипа') : rows;
  const groups = new Map<string, typeof rows>();
  for (const row of visibleRows) {
    if (row.scope !== 'За ролик' && row.scope !== '43 клипа') continue;
    const key = row.scope + ' · ' + row.code;
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key,group);
  }
  const received = new Intl.DateTimeFormat('ru-RU',{timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short'});
  const date = new Intl.DateTimeFormat('ru-RU',{timeZone:'America/New_York',dateStyle:'medium'});
  return <main>
    <h1>Цены из писем</h1>
    <p>Ставки из входящих Apify и Reddit в Instantly. Анкеты и цитаты предыдущих писем исключены.</p>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}>
      <a className="btn" aria-current={weekly ? undefined : 'page'} href={'/rates'+query(false,source)}>Всё время</a>
      <a className="btn" aria-current={weekly ? 'page' : undefined} href={'/rates'+query(true,source)}>Последние 7 дней</a>
      <a className="btn" href={'/api/rates/export'+query(weekly,source)}>Скачать CSV</a>
    </div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{([undefined,'apify','reddit'] as const).map(key=><a className="btn" key={key||'all'} href={'/rates'+query(weekly,key)} aria-current={source===key?'page':undefined}>{key?rateSourceLabel[key]:'Обе базы'}</a>)}</div>
    <p><strong>{creators}</strong> креаторов назвали ставки · <strong>{fullSet}</strong> указали цену за 43 клипа · <a href={'/rates'+query(weekly,source,!onlyClipSet)}>{onlyClipSet?'Все объёмы':'Только 43 клипа'}</a></p>
    <p>Проверено {inbound} входящих · {date.format(new Date(scannedAt))}</p>
    {groups.size>0 && <ul>{Array.from(groups,([group,quotes])=>{
      const values = quotes.map(quote=>quote.value).sort((a,b)=>a-b);
      const median = (values[Math.floor((values.length-1)/2)] + values[Math.floor(values.length/2)])/2;
      return <li key={group}>{group} · {quotes.length} ставок · медиана {median.toLocaleString('ru-RU')} · {values[0]}–{values.at(-1)}</li>;
    })}</ul>}
    {visibleRows.length===0 ? <p>За этот период ставок ещё нет.</p> : <div style={{overflowX:'auto'}}>
      <table><thead><tr><th>Дата ответа · Нью-Йорк</th><th>Креатор</th><th>База</th><th>Ставка</th><th>Объём</th><th>Письмо</th></tr></thead>
      <tbody>{visibleRows.map(row=><tr key={row.id}>
        <td style={{whiteSpace:'nowrap'}}><time dateTime={row.date}>{received.format(new Date(row.date))}</time></td>
        <td><a href={row.url}>{row.name}</a></td>
        <td>{rateSourceLabel[row.source]}</td>
        <td>{row.qualifier==='От'?'от ':''}{row.value.toLocaleString('ru-RU')} {row.code}</td>
        <td>{row.scope}</td><td><details><summary>Фрагмент</summary>{row.evidence}</details></td>
      </tr>)}</tbody></table>
    </div>}
  </main>;
}
