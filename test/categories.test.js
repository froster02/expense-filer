import test from 'node:test';
import assert from 'node:assert/strict';
import { merchantCat } from '../src/categories.js';

test('short words inside a longer name do not decide the category',()=>{
  for (const name of ['chaitanya kulkarni','gulab singh','alice dsouza','atmaram patil','bholanath joshi','sipra das','coca cola','motorola','agashe brothers','akbar khan'])
    assert.equal(merchantCat(name),undefined,name);
});

test('the real merchants still match',()=>{
  for (const [name,cat] of [['ola','Travel'],['olacabs','Travel'],['chai point','Eating out'],['chaiwala','Eating out'],['hdfc atm','Cash withdrawal'],['atm-wdl','Cash withdrawal'],['nach_groww','Investments'],['sip 1234','Investments'],['hpgas','Bills & utilities'],['lic of india','Bills & utilities'],['thyrocare labs','Health & fitness'],['apple.com','Subscriptions'],['rentomojo','Rent & home'],['house rent','Rent & home'],['cultfit','Health & fitness']])
    assert.equal(merchantCat(name),cat,name);
});
