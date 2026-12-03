import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isNearRepeat,normalize,similarity,threadsTextProblem} from '../src/lib/content/text.ts';
test('normalize drops case, emoji, punctuation and keeps Cyrillic',()=>{
 assert.equal(normalize('  UGC rates, are WILD 😅!!\n rn '),'ugc rates are wild rn');
 assert.equal(normalize('Ставки UGC?'),'ставки ugc');
});
test('near repeat ignores case, emoji, punctuation',()=>{
 assert.equal(isNearRepeat('UGC rates are WILD rn 😅','ugc rates are wild rn!!'),true);
 assert.equal(isNearRepeat('How do you price usage rights?','What filming setup do you use?'),false);
});
test('one changed word is still a repeat',()=>{
 assert.equal(isNearRepeat('net 60 payment terms should be illegal for small creators','net 90 payment terms should be illegal for small creators'),true);
});
test('short texts compare by equality',()=>{
 assert.equal(similarity('ok','OK!'),1);
 assert.equal(similarity('ok','no'),0);
});
test('threadsTextProblem',()=>{
 assert.equal(threadsTextProblem('What do you charge for raw footage?'),null);
 assert.equal(threadsTextProblem('x'.repeat(500)),null);
 assert.match(threadsTextProblem('x'.repeat(501))!,/500/);
 assert.ok(threadsTextProblem('   '));
 assert.match(threadsTextProblem('see www.site.com')!,/link/);
 assert.match(threadsTextProblem('see https://site.com/a')!,/link/);
 assert.match(threadsTextProblem('Link in bio for rates')!,/link/);
 assert.match(threadsTextProblem('dm me for details')!,/link/);
 assert.match(threadsTextProblem('ask @brand about it')!,/mention/);
 assert.match(threadsTextProblem('7 steps below 👇')!,/promise/);
 assert.match(threadsTextProblem('Part 2 tomorrow')!,/promise/);
 assert.match(threadsTextProblem('Pricing 🧵')!,/promise/);
 assert.match(threadsTextProblem('I made $4k/month from UGC')!,/earning/);
 assert.match(threadsTextProblem('they pay 500 per video')!,/earning/);
});
test('earning claims with common phrasings are blocked',()=>{
 for(const s of ['I charge 1k per video','1k/video','I make 4000 a month','500 dollars per video','10k a day','she earned $5k last month','they pulled 20k usd in a year'])
  assert.match(threadsTextProblem(s)??'',/earning/,s);
});
test('plain prices and rate questions are allowed',()=>{
 for(const s of ['Is $150 for 3 videos with usage rights fair?','Brands want usage rights for 12 months','net 60 is too long','charge 20% more for whitelisting','What do you charge for 3 videos, $150?','I post 3 a day'])
  assert.equal(threadsTextProblem(s),null,s);
});
test('dangling promises with common phrasings are blocked',()=>{
 for(const s of ["Here's what I learned:",'Part two tomorrow','part one is out','Here’s how it works','Rates (1/5)','Stay tuned','More in the comments','Here are 5 tips','details below'])
  assert.match(threadsTextProblem(s)??'',/promise/,s);
});
test('harmless "here is one" text is allowed',()=>{
 assert.equal(threadsTextProblem('Here is 1 thing I learned about pitching'),null);
});
test('threadsTextProblem refuses promotion, allows near misses',()=>{
 const blocked=['Launching soon: a platform connecting UGC creators with brand deals','Join the waitlist today','Sign up before Friday','Free signup for creators','Full guide link in the comments','Use code UGC10 at checkout','Our giveaway ends Sunday','DM for rates','DMs for collabs','Check out our new app for creators','check out my portfolio'];
 for(const t of blocked)assert.equal(threadsTextProblem(t),'text has promotion',t);
 const allowed=['I signed up for a course last spring and the editing module was the only useful part.','The brand was launching a product and wanted three hooks by Monday.','Waiting on a brand reply for a week is normal now.','Finding the missing link in my workflow took a month.','Brands love sending discount codes instead of paying for usage.','Giving away raw footage for free is how rates drop.','Check out how brands write briefs before you quote.'];
 for(const t of allowed)assert.equal(threadsTextProblem(t),null,t);
});
