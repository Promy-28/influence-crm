import {apifyCreatorRates} from '@/lib/creator-rates-server';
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
  const weekly = new URL(request.url).searchParams.get('period') === 'week';
  const rows = await apifyCreatorRates(weekly ? new Date(Date.now()-7*86400000).toISOString() : undefined);
  const csv = [
    ['ID ставки','Дата письма (UTC)','Креатор','Email','Валюта','Сумма','Условие','Объём','Фрагмент письма'],
    ...rows.map(row=>[row.id,row.date,row.name,row.email,row.code,row.value,row.qualifier,row.scope,row.evidence]),
  ].map(row=>row.map(csvCell).join(',')).join('\r\n');
  return new Response('\uFEFF'+csv,{headers:{
    'Content-Type':'text/csv; charset=utf-8',
    'Content-Disposition':'attachment; filename="apify-rates'+(weekly?'-7-days':'')+'.csv"',
    'Cache-Control':'private, no-store',
  }});
}
