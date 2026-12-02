type Sample = {url?:string; note?:string};
type Incoming = {ue_type?:number|string;direction?:string;from_address_email?:string;from?:string;body?:{text?:string}|string;text?:string;attachments?:{mimeType?:string;contentType?:string;name?:string;filename?:string}[]};

function videoLink(value:string):string|undefined {
 try {
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password)return;
  const target=url.hostname.toLowerCase()+url.pathname;
  if(/^(drive\.google\.com\/(?:file\/d\/|drive\/(?:u\/\d+\/)?folders\/)|(?:www\.)?dropbox\.com\/(?:s\/|scl\/)|(?:www\.)?instagram\.com\/reel\/|(?:www\.)?tiktok\.com\/@[^/]+\/video\/|(?:www\.)?loom\.com\/share\/|youtu\.be\/|(?:www\.)?youtube\.com\/(?:watch|shorts\/)|vimeo\.com\/\d|we\.tl\/|wetransfer\.com\/)/.test(target)||/\.(mp4|mov|webm|m4v)$/i.test(url.pathname))return url.href;
 } catch { /* malformed link */ }
}
export function submittedSamples(emails:Incoming[]|undefined, confirmed:unknown):Map<string,Sample>{
 const found=new Map<string,Sample>();
 if(Array.isArray(confirmed))for(const entry of confirmed){
  const email=String(entry?.email||'').trim().toLowerCase(),url=videoLink(String(entry?.url||''));
  if(email&&url)found.set(email,{url,note:typeof entry.note==='string'?entry.note:undefined});
 }
 for(const msg of emails??[]){
  if(Number(msg.ue_type)!==2&&!['in','inbound'].includes(msg.direction||''))continue;
  const email=String(msg.from_address_email||msg.from||'').trim().toLowerCase();
  if(!email||found.has(email))continue;
  const text=String((typeof msg.body==='string'?msg.body:msg.body?.text)||msg.text||'')
   .split(/\n\s*(?:>|On [^\n]+wrote:|From:|-----Original Message-----)/i)[0];
  const attachment=Array.isArray(msg.attachments)&&msg.attachments.some(a=>/^video\//i.test(a.mimeType||a.contentType||'')||/\.(mp4|mov|m4v|webm)$/i.test(a.filename||a.name||''));
  const delivery=/\b(?:here (?:is|are)|here['’]s|attached|(?:i|we) (?:sent|shared|uploaded|finished|completed)|(?:i|we)['’]ve (?:sent|shared|uploaded|finished|completed)|link to my)\b/i.test(text);
  const sample=/\b(?:sample video|test video|watermarked (?:video|sample)|video (?:for|to) (?:your |the )?review|(?:sample|test) (?:is|video is) (?:ready|done)|(?:reel|video).{0,35}(?:work for you|first review))\b/i.test(text);
  const url=delivery&&sample?(text.match(/https:\/\/[^\s<>"\])]+/gi)||[]).map(videoLink).find(Boolean):undefined;
  if(url||attachment)found.set(email,{url,note:attachment&&!url?'Видео во вложении письма':undefined});
 }
 return found;
}
