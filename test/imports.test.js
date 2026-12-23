import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeMonth, mergeRows } from '../src/imports.js';

const saved = {id:'first',ts:100,a:50.15};
const incoming = {id:'second',ts:90,a:1245.95};

test('merging repeats preserves the original and sorts by time',()=>{
  const rows=mergeRows([saved],[incoming,incoming,{...saved,a:99}]);
  assert.deepEqual(rows,[incoming,saved]);
});

for(const conflict of ['insert','update']){
  test('retries a concurrent month '+conflict,async()=>{
    let reads=0;
    let write;
    const client={from:()=>({
      select(){return this},
      eq(){return this},
      async maybeSingle(){
        reads++;
        if(reads===1 && conflict==='insert')return {data:null};
        return {data:{updated_at:reads,data:{rows:reads===1?[]:[saved]}}};
      },
      insert(){
        return {select:()=>({maybeSingle:()=>({error:{code:'23505'}})})};
      },
      update(body){
        write=body.data;
        return {
          eq(field,value){
            if(field==='updated_at') assert.equal(value,reads);
            return this;
          },
          select:()=>({maybeSingle:()=>({data:reads===1?null:{path:'months/2026-01'}})})
        };
      }
    })};
    await mergeMonth(client,'months/2026-01',[incoming]);
    assert.equal(reads,2);
    assert.deepEqual(write.rows,[incoming,saved]);
  });
}
