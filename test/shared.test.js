import test from 'node:test';
import assert from 'node:assert/strict';
import { effect, total, useCash } from '../src/shared.js';

const owed=(list,marks={})=>total(list.map(r=>effect(r,marks[r.id],'Both',r.cat)));

test('she owes her share of what I paid, and I owe my share of what she paid',()=>{
  assert.equal(owed([{id:'a',d:'D',a:1000}]),500);
  assert.equal(owed([{id:'a',d:'D',a:800,by:'Her'}]),-400);
  assert.equal(owed([{id:'a',d:'D',a:1000},{id:'b',d:'D',a:800,by:'Her'}],{a:{who:'Both',mine:300}}),300);
  assert.equal(owed([{id:'a',d:'D',a:1000}],{a:{who:'Me'}}),0);
  assert.equal(owed([{id:'a',d:'D',a:1000,by:'Her'}],{a:{who:'Me'}}),-1000);
});

test('settling up brings the balance back to zero from either side',()=>{
  const cat='Settle up';
  assert.equal(owed([{id:'a',d:'D',a:100.01},{id:'s',d:'C',a:50,cat}]),0);
  assert.equal(owed([{id:'a',d:'D',a:800,by:'Her'},{id:'s',d:'D',a:400,cat}]),0);
});

test('cash I log comes off earlier withdrawals once, and comes back when the entry goes',()=>{
  const rows=[
    {id:'old',date:'2026-01-01',ts:1,a:5000,cash:true},
    {id:'w1',date:'2026-03-01',ts:2,a:500,cash:true},
    {id:'w2',date:'2026-03-10',ts:3,a:2000,cash:true},
    {id:'later',date:'2026-03-20',ts:5,a:900,cash:true},
    {id:'h',date:'2026-03-12',ts:4,a:2300.5,d:'D',hand:true},
    {id:'hers',date:'2026-03-12',ts:4,a:700,d:'D',hand:true,by:'Her'},
  ];
  const isW=r=>!!r.cash, a=()=>rows.slice(0,4).map(r=>r.a);
  useCash(rows,isW);useCash(rows,isW);
  assert.deepEqual(a(),[5000,199.5,0,900]);
  rows.splice(4,1);
  useCash(rows,isW);
  assert.deepEqual(a(),[5000,500,2000,900]);
});
