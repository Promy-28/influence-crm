import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticFollowupAllowed,followupCurrent} from '../src/lib/followup-policy.ts';

test('automatic followup requires an open next step, 48 hours and the original message',()=>{
 const now=Date.parse('2026-12-02T20:00:00Z');
 const context={complete:true,canonical:{body:{text:'Yes, I am interested'}},thread:{
  state:'waiting_on_them',latestInboundId:'in',latestMessageId:'out',
  lastMessageAt:new Date(now-48*3600000).toISOString(),
  messages:[{id:'out',direction:'out',text:'Please send your video when ready.'}],
 }};
 assert.equal(automaticFollowupAllowed(context),true);
 assert.equal(followupCurrent(context,'out',now-1),false);
 assert.equal(followupCurrent(context,'out',now),true);
 assert.equal(followupCurrent(context,'other',now),false);
 context.canonical.body.text='Please unsubscribe.';
 assert.equal(automaticFollowupAllowed(context),false);
 context.canonical.body.text='Yes';
 context.thread.messages[0].text='Thanks, we will review your video.';
 assert.equal(automaticFollowupAllowed(context),false);
});