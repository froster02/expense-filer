import test from 'node:test';
import assert from 'node:assert/strict';
import { effect, fromSplit, toSplit, total, useCash } from '../src/shared.js';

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

test('a split arrives on the other account as their share, and both balances agree',()=>{
  const S='Settle up', cases=[
    [{id:'a',d:'D',a:385,cat:'Food delivery',hand:true},{who:'Both',mine:100},285],
    [{id:'b',d:'D',a:100.01,cat:'Groceries'},{who:'Both',share:true},50],
    [{id:'c',d:'D',a:500,cat:'Travel'},{who:'Her',share:true},500],
    [{id:'d',d:'D',a:800,cat:'Eating out',hand:true,by:'Her'},{who:'Me'},0],
    [{id:'e',d:'D',a:400,cat:S,hand:true,by:'Me'},{},null],
    [{id:'f',d:'C',a:250,cat:S},{share:true},null],
  ];
  for(const [r,mark,share] of cases){
    const s=toSplit({date:'2026-03-01',mer:'X',...r},mark,'Both',r.cat,r.cat!==S);
    const {row,mark:m}=fromSplit(s,'Asha',['Food delivery','Groceries','Travel','Eating out']);
    assert.equal(effect(row,m,'Me',row.cat),-effect(r,mark,'Both',r.cat),r.id);
    if(share!=null)assert.equal(s.share,share,r.id);
    assert.equal(toSplit(row,m,'Both',row.cat,true),null,'never sent back');
  }
});

test('nothing is sent unless it was split on purpose',()=>{
  const r={id:'a',date:'2026-03-01',d:'D',a:1000,mer:'X',cat:'Shopping'};
  assert.equal(toSplit(r,undefined,'Both',r.cat,true),null);
  assert.equal(toSplit(r,{who:'Both'},'Both',r.cat,true),null); // labelled before she joined
  assert.equal(toSplit(r,{who:'Me',share:true},'Both',r.cat,true),null);
  assert.equal(toSplit({...r,cat:'Salary'},{share:true},'Both','Salary',false),null);
  assert.deepEqual(Object.keys(toSplit(r,{share:true},'Both',r.cat,true)),['id','date','what','cat','amount','share','payer']);
});
