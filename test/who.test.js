import test from 'node:test';
import assert from 'node:assert/strict';
import { myPart, splitMark, usualFor, usualWho, whoOf, whoTotals } from '../src/who.js';

test('an expense without a valid label takes the usual one',()=>{
  assert.equal(whoOf(undefined),'Both');
  assert.equal(whoOf({cat:'Travel',filed:true},'Me'),'Me');
  assert.equal(whoOf({who:'Someone'}),'Both');
  assert.equal(whoOf({who:'Me'},'Both'),'Me');
  assert.equal(usualWho({}),'Both');
  assert.equal(usualWho({whoDefault:'Me'}),'Me');
});

test('my part follows the label, and is half for Both unless I typed an amount',()=>{
  const r={a:900};
  assert.equal(myPart(r,{who:'Me',mine:20}),900);
  assert.equal(myPart(r,{who:'Her',mine:20}),0);
  assert.equal(myPart(r,undefined),450);
  assert.equal(myPart(r,{who:'Both',mine:300.5}),300.5);
  for (const mine of [0,900,1000,-5,'x',null]) assert.equal(myPart(r,{who:'Both',mine}),450);
});

test('typing a split keeps the other marks and turns all or nothing into Me or Her',()=>{
  const mark={cat:'Travel',filed:true,who:'Both',mine:10};
  assert.deepEqual(splitMark(mark,900,300.5),{cat:'Travel',filed:true,who:'Both',mine:300.5});
  assert.deepEqual(splitMark(mark,900,900),{cat:'Travel',filed:true,who:'Me'});
  assert.deepEqual(splitMark(mark,900,0),{cat:'Travel',filed:true,who:'Her'});
  assert.deepEqual(splitMark(undefined,900,450),{who:'Both'});
});

test('mine and hers always add up to what was paid',()=>{
  const list=[{id:'a',a:0.1},{id:'b',a:100.01},{id:'c',a:499.5},{id:'d',a:1200}];
  const marks={a:{who:'Me'},b:{filed:true},c:{who:'Her'},d:{who:'Both',mine:300}};
  assert.equal(myPart(list[1],marks.b),50.01);
  assert.deepEqual(whoTotals(list,marks),{Me:0.1,Both:1300.01,Her:499.5,paid:1799.61,mine:350.11,hers:1449.5});
  assert.equal(whoTotals([],{}).mine,0);
});

test('money sent to a person stays mine until it is labelled',()=>{
  const usualOf=r=>usualFor(r.cat,{whoDefault:'Both'});
  const list=[{id:'a',a:20000,cat:'Sent to people'},{id:'b',a:100,cat:'Groceries'}];
  assert.equal(whoTotals(list,{},usualOf).mine,20050);
  assert.equal(whoTotals(list,{a:{who:'Both'}},usualOf).mine,10050);
});
