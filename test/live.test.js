import test from 'node:test';
import assert from 'node:assert/strict';
import {watchAlerts} from '../src/live.js';

test('coalesces inbox events and catches up on return, then unsubscribes',t=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout']});
  globalThis.window=new EventTarget();
  globalThis.document=new EventTarget();
  t.after(()=>{delete globalThis.window;delete globalThis.document});
  let notify, count=0, removed=false;
  const channel={
    on(type,filter,cb){
      assert.equal(filter.filter,'user_id=eq.owner');
      assert.equal(filter.event,'INSERT');
      notify=cb;
      return this;
    },
    subscribe(cb){cb('SUBSCRIBED');return this}
  };
  const client={channel:()=>channel,removeChannel:c=>{removed=c===channel}};
  const stop=watchAlerts(client,'owner',{ready:()=>true,google:()=>false,refresh:()=>count++});
  notify();notify();
  t.mock.timers.tick(900);
  assert.equal(count,1);
  document.hidden=true;
  notify();
  t.mock.timers.tick(60000);
  assert.equal(count,1);
  document.hidden=false;
  document.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(900);
  assert.equal(count,2);
  stop();
  assert(removed);
  window.dispatchEvent(new Event('online'));
  t.mock.timers.tick(60000);
  assert.equal(count,2);
});
