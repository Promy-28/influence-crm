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
