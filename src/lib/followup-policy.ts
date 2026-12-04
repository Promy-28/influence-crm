export function followupDue(thread:any,now=Date.now()){
 const at=Date.parse(thread?.lastMessageAt||'');
 return thread?.state==='waiting_on_them'&&!!thread.latestInboundId&&!!thread.latestMessageId&&Number.isFinite(at)&&now-at>=48*3600000&&!thread.messages?.some((m:any)=>m.direction==='scheduled');
}
export function followupCurrent(context:any,anchor:string,now=Date.now()){return context?.complete===true&&followupDue(context.thread,now)&&context.thread.latestMessageId===anchor}
export const followupInstruction='Это именно ФОЛОУАП: мы уже ответили и ждём креатора 48+ часов. То, что мяч на стороне креатора, — причина напомнить, а не причина отказаться от черновика. Подготовь короткий доброжелательный английский follow-up по полной переписке: мы ждём ответа более 48 часов. Напомни только конкретный последний открытый вопрос или следующий шаг, не проси уже выполненное, не выдумывай новые условия, сроки или одобрение. Если последний исходящий завершает разговор, подтверждает получение без следующего шага или не требует ответа — requiresClarification=true, объясни владельцу, почему фолоуап не нужен. Русское пояснение: на чём остановились и о чём напоминаем. Только черновик, без отправки.';

export function followupProposal(answer:string,body:string,clarification:boolean){
 if(!body.trim()&&/мяч|фолоу.?ап.{0,30}рано|рано.{0,40}(?:сторон|жд)/i.test(answer)&&!/закрыт|заверш[её]н|отказ|не заинтерес|closed|declined|unsubscribe/i.test(answer))return {answer:'Креатор не ответил на наше последнее письмо более 48 часов. Предлагаю коротко напомнить о нём и уточнить, хочет ли он продолжить — без новых условий и обещаний.',draftBody:"Have you had a chance to look at my last email? Let me know if you have any questions or if you'd like to continue.",requiresClarification:false};
 return {answer,draftBody:body,requiresClarification:clarification};
}

export function automaticFollowupAllowed(context:any){
 const inbound=String(context?.canonical?.body?.text||'').split(/\n\s*(?:>|On [^\n]+wrote:|From:)/i)[0];
 if(!inbound.trim()||/\b(?:unsubscribe|stop (?:emailing|contacting)|remove me|not interested|no longer interested|not a fit|(?:i|we)(?:['’]ll| will) pass|do not contact)\b/i.test(inbound))return false;
 const outbound=String(context?.thread?.messages?.find((m:any)=>m.id===context.thread.latestMessageId)?.text||'').split(/\n\s*(?:>|On [^\n]+wrote:|From:)/i)[0];
 return /\?|\b(?:let me know|please (?:send|share|confirm|let|reply|sign|upload)|could you|can you|if you(?:['’]d| would) like)\b/i.test(outbound)&&
   !/\b(?:we(?:['’]ll| will) (?:be in touch|get back|review it|review your)|no need to reply)\b/i.test(outbound);
}
