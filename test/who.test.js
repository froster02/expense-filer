import test from 'node:test';
import assert from 'node:assert/strict';
import { whoOf, whoTotals } from '../src/who.js';

test('an expense without a valid label counts as Me',()=>{
  assert.equal(whoOf(undefined),'Me');
  assert.equal(whoOf({cat:'Travel',filed:true}),'Me');
  assert.equal(whoOf({who:'Someone'}),'Me');
  assert.equal(whoOf({who:'Her'}),'Her');
});

test('totals stay separate per label and add up to the paise',()=>{
  const list=[{id:'a',a:0.1},{id:'b',a:0.2},{id:'c',a:499.5},{id:'d',a:1200}];
  const marks={b:{filed:true},c:{who:'Her'},d:{who:'Both'}};
  assert.deepEqual(whoTotals(list,marks),{Me:0.3,Her:499.5,Both:1200});
  assert.deepEqual(whoTotals([],marks),{Me:0,Her:0,Both:0});
});
