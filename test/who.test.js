import test from 'node:test';
import assert from 'node:assert/strict';
import { myPart, shareOf, usualFor, usualWho, whoOf, whoTotals } from '../src/who.js';

test('an expense without a valid label takes the usual one',()=>{
  assert.equal(whoOf(undefined),'Both');
  assert.equal(whoOf({cat:'Travel',filed:true},'Me'),'Me');
  assert.equal(whoOf({who:'Someone'}),'Both');
  assert.equal(whoOf({who:'Me'},'Both'),'Me');
  assert.equal(usualWho({}),'Both');
  assert.equal(usualWho({whoDefault:'Me'}),'Me');
});

test('my share follows the label, and is half for Both unless changed',()=>{
  assert.equal(shareOf({who:'Me',share:20}),100);
  assert.equal(shareOf({who:'Her',share:20}),0);
  assert.equal(shareOf(undefined),50);
  assert.equal(shareOf({share:30}),30);
  assert.equal(shareOf({who:'Both',share:30}),30);
  for (const share of [0,100,-5,'x',null]) assert.equal(shareOf({who:'Both',share}),50);
});

test('mine and hers always add up to what was paid',()=>{
  const list=[{id:'a',a:0.1},{id:'b',a:100.01},{id:'c',a:499.5},{id:'d',a:1200}];
  const marks={a:{who:'Me'},b:{filed:true},c:{who:'Her'},d:{who:'Both',share:25}};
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
