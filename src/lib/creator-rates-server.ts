import 'server-only';
import {db} from '@/lib/db';
import {creatorRateQuotes} from './creator-rate-quotes';

type Message = {
  id: string; at: string; body: string; inst_email_id: string | null;
  creators: {id: string; email: string; first_name: string | null};
};

export async function apifyCreatorRates(since?: string) {
  const messages: Message[] = [];
  for (let start = 0; ; start += 500) {
    let query = db.from('messages')
      .select('id,at,body,inst_email_id,creators!inner(id,email,first_name)')
      .eq('direction','in').eq('creators.source','apify')
      .order('at',{ascending:false}).order('id').range(start,start+499);
    if (since) query = query.gte('at',since);
    const {data} = await query.throwOnError();
    messages.push(...data);
    if (data.length < 500) break;
  }
  const seen = new Set<string>();
  return messages.flatMap(message => {
    const creator = message.creators;
    return creatorRateQuotes(message.body).flatMap((quote, index) => {
      const key = JSON.stringify([creator.id, message.inst_email_id || message.body, quote.code, quote.value, quote.scope]);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{...quote, id: message.id + ':' + index, date: message.at, creatorId: creator.id, email: creator.email, name: creator.first_name || creator.email}];
    });
  });
}
