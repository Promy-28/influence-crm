import {test} from 'node:test';
import assert from 'node:assert/strict';
import {creatorRateQuotes,latestSentBriefScope} from '../src/lib/creator-rate-quotes.ts';

test('tracks a quoted rate with currency and scope', () => {
  const [quote] = creatorRateQuotes("My rate for the 43 raw clips is USD 1,200.");
  assert.equal(quote?.value,1200);
  assert.equal(quote?.code,'USD');
  assert.equal(quote?.scope,'43 клипа');
});

test('does not count prices from the quoted outreach', () => {
  assert.deepEqual(creatorRateQuotes("Yes, I’m interested!   > On Tuesday, we wrote: > Our clients pay $900 per video."),[]);
});

test('preserves price-only replies for manual scope review', () => {
  assert.equal(creatorRateQuotes('$800')[0]?.scope,'Уточнить объём');
});

test('a legacy full set is not the brief for 43 clips', () => {
  const [quote] = creatorRateQuotes('For the full set (1 video, 1 body and 3 hooks), my rate is $550.');
  assert.equal(quote?.scope,'Пакет');
});

test('a creator counteroffer is a rate even when phrased as a question', () => {
  const [quote] = creatorRateQuotes('Could you meet me at $100 for one edited full video?');
  assert.equal(quote?.value,100);
});

test('the creator rejecting or accepting our amount is not quoting it', () => {
  assert.deepEqual(creatorRateQuotes("Thanks for the offer, but $50 doesn't work for me."),[]);
  assert.deepEqual(creatorRateQuotes("I’m happy to move forward with the $50 offer."),[]);
});

test('uses only the latest applicable brief sent before the quote in the same thread and account', () => {
  const reply = {thread_id:'creator-thread',eaccount:'sender',ue_type:2,timestamp_created:'2026-12-04T18:33:00Z'};
  const sent = {...reply,ue_type:3,timestamp_created:'2026-12-04T18:00:00Z',body:{text:'Brief: 43 short clips, 3 to 20 seconds each.'}};
  const revised = {...sent,timestamp_created:'2026-12-04T18:15:00Z',body:{text:'New scope: one edited video only.'}};
  const unrelated = {...revised,thread_id:'another-thread'};
  const future = {...revised,timestamp_created:'2026-12-04T18:34:00Z'};
  const wrongMailbox = {...revised,eaccount:'different'};
  assert.equal(creatorRateQuotes('My rate for the full set would be $450.')[0]?.refersToFullSet,true);
  assert.equal(latestSentBriefScope(reply,[sent,unrelated,future,wrongMailbox]),'43 клипа');
  assert.equal(latestSentBriefScope(reply,[sent,revised]),'Пакет');
});
