import test from 'node:test';
import assert from 'node:assert/strict';
import {submittedSamples} from '../src/lib/submitted-samples.ts';

test('marks actual incoming samples and attachments without counting promises or quoted mail',()=>{
 const link='https://drive.google.com/file/d/FILE/view';
 const sample=submittedSamples([
  {ue_type:2,from_address_email:'Creator@example.com',body:{text:"Here's my sample video: "+link}},
  {ue_type:2,from_address_email:'promise@example.com',text:"I'll send a test video tomorrow. Portfolio: "+link},
  {ue_type:2,from_address_email:'quoted@example.com',text:"Thanks!\n> Here's my sample video: "+link},
  {ue_type:3,from_address_email:'outbound@example.com',text:"Here's my sample video: "+link},
  {ue_type:2,from_address_email:'attached@example.com',attachments:[{filename:'sample.mp4'}]},
 ],[]);
 assert.deepEqual([...sample.keys()],['creator@example.com','attached@example.com']);
 assert.equal(sample.get('creator@example.com')?.url,link);
});