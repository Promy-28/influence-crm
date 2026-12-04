import {test} from 'node:test';
import assert from 'node:assert/strict';
import {creatorRateQuotes} from '../src/lib/creator-rate-quotes.ts';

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
