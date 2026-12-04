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
