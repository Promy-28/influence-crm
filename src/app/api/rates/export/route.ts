import {creatorRates,rateSource,rateSourceLabel} from '@/lib/creator-rates-server';
import {requireSession} from '@/lib/db';

export const dynamic = 'force-dynamic';

function csvCell(value: string | number) {
  if (typeof value === 'number') return String(value);
  const safe = /^\s*[=+@\-\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g,'""') + '"';
}

export async function GET(request: Request) {
  try { await requireSession(); }
  catch { return new Response('Нужно войти',{status:401}); }
  const parameters = new URL(request.url).searchParams;
  const weekly = parameters.get('period') === 'week';
  const source = rateSource(parameters.get('source'));
  const history = await creatorRates(weekly ? new Date(Date.now()-7*86400000).toISOString() : undefined,source);
  const rows = parameters.get('scope')==='43' ? history.rows.filter(row=>row.scope==='43 клипа') : history.rows;
  const csv = [
    ['ID ставки','Дата письма (UTC)','Креатор','База','Email','Валюта','Сумма','Условие','Объём','Фрагмент письма'],
    ...rows.map(row=>[row.id,row.date,row.name,rateSourceLabel[row.source],row.email,row.code,row.value,row.qualifier,row.scope,row.evidence]),
  ].map(row=>row.map(csvCell).join(',')).join('\r\n');
  return new Response('\uFEFF'+csv,{headers:{
    'Content-Type':'text/csv; charset=utf-8',
    'Content-Disposition':'attachment; filename="creator-rates'+(weekly?'-7-days':'')+'.csv"',
    'Cache-Control':'private, no-store',
  }});
}
