import { watchAlerts } from './live.js';
import { sampleDb } from './demo.js';
import { demo, sb, SUPABASE_URL, SUPABASE_KEY } from './supabase.js';
import { mergeMonth } from './imports.js';
import { WHO, myPart, splitMark, usualFor, usualWho, whoOf, whoTotals } from './who.js';
import { SETTLE, effect, fromHer, fromSplit, toSplit, total, useCash } from './shared.js';
import { makeDb } from './db.js';
import { appsScript } from './script.js';
import { merchantCat } from './categories.js';
import { PARSER, clean, num, parse } from './parse.js';
import * as gm from './gmail.js';
import { initTheme } from './theme.js';

let SAL=0, YEAR=new Date().getFullYear(), SELF=/(?!)/;
const MN=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const EXCL=new Set(['Card bill payment','Self transfer','Card credit',SETTLE]);
const INV='Investments';
const CATS=['Food delivery','Groceries','Eating out','Shopping','Travel','Fuel','Subscriptions','Bills & utilities','Health & fitness','Rent & home','Cash withdrawal','Sent to people',INV,'Card bill payment','Self transfer',SETTLE,'Other','Salary','Received from people','Cashback & refunds','Interest & dividends','Card credit','Other income'];

let allRows=[], rows=[], marks={}, sel=new Date().getMonth()+1, shown=200, db=null, busy=false;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const rupees=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
const paise=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const inr2=n=>(Math.round(n*100)%100?paise:rupees).format(n);
const status=t=>$('status').textContent=t;

/* ---------- categories ---------- */
function categorise(o){
  if(o.cat) return o.cat;
  const s=(o.mer+' '+(o.vpa||'')).toLowerCase();
  if(SELF.test(s)) return 'Self transfer';
  if(o.d==='C'){
    if(/salary|sal |payroll|hsbc software|hsbc electronic/.test(s)) return 'Salary';
    if(/cashback|refund|reversal|reward/.test(s)) return 'Cashback & refunds';
    if(/interest|dividend|int\.pd|redemption|nach/.test(s)) return 'Interest & dividends';
    if(o.vpa||/^[a-z .]+$/.test(s.trim())) return 'Received from people';
    return 'Other income';
  }
  const known=merchantCat(s);if(known) return known;
  const nm=o.mer.toLowerCase().trim();
  if(/^(mr|mrs|miss|ms)\b/.test(nm) || (/^[a-z .]+$/.test(nm) && nm.split(/\s+/).length>=2 && nm.split(/\s+/).length<=4 && !/@okbiz|@axisb|@hdfcbank|@icici|razorpay|payu|bharatpe/.test(o.vpa||''))) return 'Sent to people';
  return 'Other';
}
function istDate(iso){const d=new Date(new Date(iso).getTime()+5.5*3600e3);return d.toISOString().slice(0,10)}

/* ---------- data ---------- */
const catOf=r=>{if(marks[r.id]&&marks[r.id].cat)return marks[r.id].cat;let c=catCache.get(r.id);if(c===undefined){c=baseCat(r);catCache.set(r.id,c)}return c};
const isFiled=r=>!!(marks[r.id]&&marks[r.id].filed);
const spending=r=>r.d==='D'&&!EXCL.has(catOf(r))&&catOf(r)!==INV; // an expense, whoever paid it
const counted=r=>spending(r)&&!fromHer(r); // an expense that left my account
function stats(list,salAmt){
  let spent=0,inv=0,inc=0,recv=0,cr=0,db_=0,unf=0,settled=0;const cat={},myCat={},flowD={},flowC={};
  for(const r of list){
    const c=catOf(r);
    if(!isFiled(r)&&!EXCL.has(c))unf++;
    if(c===SETTLE)settled+=fromHer(r)?r.a:-r.a;
    if(r.by==='Her'){if(spending(r))myCat[c]=(myCat[c]||0)+mine(r);continue} // my share counts, but no money left my account
    if(r.d==='D'){db_+=r.a;flowD[c]=(flowD[c]||0)+r.a;if(c===INV)inv+=r.a;else if(!EXCL.has(c)){spent+=r.a;cat[c]=(cat[c]||0)+r.a;myCat[c]=(myCat[c]||0)+mine(r)}}
    else{cr+=r.a;flowC[c]=(flowC[c]||0)+r.a;if(c==='Received from people'&&!prefs.countReceived)recv+=r.a;else if(!EXCL.has(c)&&c!=='Salary')inc+=r.a}
  }
  // Round at the currency boundary before calculating balances and rates.
  const money=n=>Math.round(n*100)/100;
  spent=money(spent);inv=money(inv);inc=money(inc);
  const income=money(salAmt+inc);
  return {spent,inv,inc,recv,income,net:money(income-spent),left:money(income-spent-inv+settled),cr,db:db_,cat,myCat,flowD,flowC,unf,sal:salAmt,pct:salAmt?spent/salAmt*100:0};
}
const inMonth=(r,m)=>m===0||+r.date.slice(5,7)===m;
const monthsCovered=()=>{const now=new Date();return now.getFullYear()===YEAR?now.getMonth()+1:12};

/* ---------- budget ---------- */
const NOSPEND=new Set(['Salary','Received from people','Cashback & refunds','Interest & dividends','Other income']);
const SPEND=CATS.filter(c=>!EXCL.has(c)&&c!==INV&&!NOSPEND.has(c));
let bud={cats:{},months:{}}, bscope='all', bTimer=null;
const ymKey=m=>`${YEAR}-${String(m).padStart(2,'0')}`;
const hasOv=(c,m)=>{const o=bud.months[ymKey(m)];return !!o&&Object.prototype.hasOwnProperty.call(o,c)};
const eff=(c,m)=>hasOv(c,m)?+bud.months[ymKey(m)][c]||0:(+bud.cats[c]||0);
/* Carry over: what a category leaves unspent in a finished month is added to the next month.
   Only unused money moves (an overspend is not taken off next month). A category can carry at most
   one extra month of its limit, except Travel and Shopping, which save up for big buys. It starts
   again every January, and from the month before carry over was switched on. */
const UNCAPPED=new Set(['Travel','Shopping']);
const rollOn=c=>!!(bud.roll&&bud.roll.on&&!(bud.roll.off||{})[c]);
function carryIn(c,m){
  if(!rollOn(c)||m<2)return 0;
  const since=bud.roll.since||nowYm(), sy=+since.slice(0,4), start=sy<YEAR?1:sy>YEAR?13:+since.slice(5,7);
  let carry=0;
  for(let k=start;k<m;k++){
    const B=eff(c,k);if(!B){carry=0;continue}
    const left=Math.max(0,B+carry-(mtot[ymOf(YEAR,k)+'|'+c]||0)), next=eff(c,k+1);
    carry=UNCAPPED.has(c)?left:Math.min(left,next);
  }
  return carry;
}
const avl=(c,m)=>{const B=eff(c,m);return B?B+carryIn(c,m):0};
function saveBudgets(){clearTimeout(bTimer);bTimer=setTimeout(async()=>{if(!db)return;try{await db.doc('budgets/default').set({cats:bud.cats,months:bud.months,roll:bud.roll||null,at:Date.now()});$('bsaved').textContent='Saved'}catch(err){$('bsaved').textContent='Could not save: '+(err.code||err.message)}},400)}
let bedit=false;
function budget(st,mc){
  const now=new Date(), isCurYr=now.getFullYear()===YEAR;
  const dim=sel?new Date(YEAR,sel,0).getDate():0;
  const pace=sel===0?(isCurYr?daysIn()/365*12/mc:1):(isCurYr&&now.getMonth()+1===sel?now.getDate()/dim:1);
  const label=sel===0?`Jan to ${MN[mc-1]}`:`${MN[sel-1]} ${YEAR}`;
  $('bh').textContent='Budget, '+label;
  $('bedit').textContent=bedit?'Done':'Edit limits';$('bedit').classList.toggle('p',bedit);$('btools').hidden=!bedit;
  $('brows').classList.toggle('editing',bedit);
  $('broll').checked=!!(bud.roll&&bud.roll.on);
  $('bscope').hidden=!sel;
  if(sel)$('bscope').innerHTML=`<span class="s mute">Changes apply to</span><button data-s="all" aria-pressed="${bscope==='all'}">Every month</button><button data-s="month" aria-pressed="${bscope==='month'}">Only ${MN[sel-1]}</button>`;
  const FM=sel?bmodel(sel):null;
  let tb=0,ts=0,over=0;
  const rowsB=SPEND.map(c=>{
    const b=sel?eff(c,sel):(+bud.cats[c]||0), ci=sel&&b?carryIn(c,sel):0, s=st.myCat[c]||0, ov=sel&&hasOv(c,sel);
    let B=0;if(sel)B=b+ci;else for(let m=1;m<=mc;m++)B+=eff(c,m);
    const fm=FM&&FM.cats.find(x=>x.c===c);let k,t;
    if(fm){k=fm.k;t=kTxt(fm,FM)} // same wording as the Home budget card
    else if(!B){k=s?'none':'idle';t=s?'No budget':''}
    else if(s>B){k='over';t='✕ Over by '+inr(s-B)}
    else if(s>=B*.8||(pace<1&&s>B*pace*1.1)){k='warn';t=`▲ ${Math.round(s/B*100)}% used`}
    else{k='ok';t='✓ On track'}
    if(k==='over')over++;
    if(B){tb+=B;ts+=s}
    return {c,b,B,ci,s,k,t,ov,p:B?s/B:0,proj:fm?fm.proj:0,cross:fm?fm.cross:null}});
  const rank={over:0,risk:1,warn:2,ok:3,paid:3,none:4,idle:5};
  rowsB.sort((a,b)=>rank[a.k]-rank[b.k]||b.p-a.p||b.s-a.s);
  const left=tb-ts, daysLeft=sel&&pace<1?dim-now.getDate()+1:0, nb=rowsB.filter(r=>r.B).length;
  $('bsum').hidden=!tb;
  $('bsum').innerHTML=!tb?'':`<p class="bbig">${left>=0?`You have <b class="gain">${inr(left)}</b> left`:`You're <b class="loss">${inr(-left)}</b> over`} <span class="mute">of ${inr(tb)}</span></p>${daysLeft?`<p class="s mute" style="margin:0">${daysLeft} day${daysLeft>1?'s':''} to go${left>0?` · about ${inr(left/daysLeft)} a day`:''}</p>`:''}`;
  const show=bedit?rowsB:rowsB.filter(r=>r.B||r.b);
  const rollable=bud.roll&&bud.roll.on;
  let html=!bedit?show.filter(r=>r.B).map(r=>simpleRow(r,sel)).join(''):show.map(r=>`<div class="brow ${r.k==='risk'?'warn':r.k}">
    <div class="bh1"><span class="nm"><i class="sw" style="background:${col(r.c)}"></i>${esc(r.c)}${r.ov?` <small class="ovt">only ${MN[sel-1]}</small>`:''}</span><span class="st">${esc(r.t)}</span></div>
    ${bedit?`<div class="bed"><span class="step"><button data-step="-500" data-c="${esc(r.c)}" aria-label="Lower ${esc(r.c)} budget by 500">−</button><input type="number" inputmode="numeric" min="0" step="500" data-c="${esc(r.c)}" value="${r.b||''}" placeholder="No limit" aria-label="Monthly budget for ${esc(r.c)}"><button data-step="500" data-c="${esc(r.c)}" aria-label="Raise ${esc(r.c)} budget by 500">+</button></span>${rollable&&r.b?`<button class="rollb" data-roll="${esc(r.c)}" aria-pressed="${rollOn(r.c)}" aria-label="Carry over unused ${esc(r.c)} budget">↻</button>`:''}${r.ov?`<button class="lnk" data-reset="${esc(r.c)}">Use usual ${inr(+bud.cats[r.c]||0)}</button>`:''}</div>`:''}
    ${r.B||!bedit?`<div class="bt" data-tip="${tip(`${r.c}\nSpent ${inr(r.s)}${r.B?` of ${inr(r.B)} (${Math.round(r.p*100)}%)`:''}${r.B&&pace<1?`\nBy today you'd expect ${inr(r.B*pace)}`:''}`)}"><span class="t"><span class="f" style="width:${r.B?Math.min(100,r.p*100):0}%"></span>${r.B&&pace<1&&r.k!=='paid'?`<span class="pace" style="left:${pace*100}%"></span>`:''}</span>
      <small class="mute">${inr(r.s)}${r.B?` of ${inr(r.B)}`:' spent'}${r.ci?` · <span class="carry">↻ ${inr(r.ci)} carried</span>`:''}</small></div>`:''}
  </div>`).join('');
  if(!bedit){
    const un=rowsB.filter(r=>!r.B&&r.s),us=un.reduce((a,r)=>a+r.s,0);
    if(!nb)html=`<div class="bempty"><p style="margin:0 0 4px"><b>No budgets yet.</b></p><p class="mute s" style="margin:0 0 12px">Give a category a monthly limit and the app tracks it every day.</p><button class="p" data-add="1">Set budgets</button></div>`;
    else if(un.length)html+=`<p class="s mute bun">${inr(us)} spent in ${un.length} categor${un.length>1?'ies':'y'} with no budget. <button class="lnk" data-add="1">+ Add a budget</button></p>`;
  }
  $('brows').innerHTML=html;
  $('bdot').hidden=!rowsB.some(r=>r.k==='over'||r.k==='warn'||r.k==='risk');
}
/* ---------- budget forecast ---------- */
let mtot={}; // my share per month and category, which is what budgets count
const ymOf=(y,m)=>`${y}-${pad(m)}`;
function buildMonthTotals(){mtot={};for(const r of allRows)if(spending(r)){const k=r.date.slice(0,7)+'|'+catOf(r);mtot[k]=(mtot[k]||0)+mine(r)}}
function usual(c,m){ // median of the 3 months before month m of YEAR (crosses into last year)
  const v=[];for(let i=1;i<=3;i++){const d=new Date(YEAR,m-1-i,1);const k=ymOf(d.getFullYear(),d.getMonth()+1);if(d.getFullYear()<YEAR&&!allRows.some(r=>r.date.startsWith(k)))continue;v.push(mtot[k+'|'+c]||0)}
  if(!v.length)return 0;v.sort((a,b)=>a-b);return v[Math.floor(v.length/2)];
}
const LUMPY=new Set(['Rent & home','Bills & utilities','Subscriptions','Travel','Health & fitness','Cash withdrawal']); // paid in one go, not day by day
function bmodel(m){
  const now=new Date(), cur=now.getFullYear()===YEAR&&now.getMonth()+1===m;
  const dim=new Date(YEAR,m,0).getDate(), day=cur?now.getDate():dim, left=dim-day;
  const st=stats(rows.filter(r=>inMonth(r,m)),salOf(m));
  const w=day>=10?.65:day>=5?.4:.2;
  const cats=SPEND.map(c=>{
    const L=eff(c,m), ci=L?carryIn(c,m):0, B=L+ci, s=st.myCat[c]||0, u=usual(c,m), lumpy=LUMPY.has(c), rate=lumpy?0:w*(s/day)+(1-w)*(u/dim), proj=s+rate*left; // one-off categories are not projected
    let cross=null;if(B&&s<B&&rate>0&&left>0){const d=day+Math.ceil((B-s)/rate);if(d<=dim)cross=d}
    let k='idle';if(B){k=s>B?'over':lumpy&&s>=B*.9?'paid':proj>B*1.02?'risk':s>=B*.8?'warn':'ok'}else if(s)k='none';
    return {c,B,ci,s,u,proj,cross,k,p:B?s/B:0}});
  const bc=cats.filter(x=>x.B), tb=bc.reduce((a,x)=>a+x.B,0), ts=bc.reduce((a,x)=>a+x.s,0), tp=bc.reduce((a,x)=>a+Math.max(x.s,x.proj),0);
  const rank={over:0,risk:1,warn:2,ok:3,paid:4,none:5,idle:6};
  bc.sort((a,b)=>rank[a.k]-rank[b.k]||(a.cross||99)-(b.cross||99)||b.p-a.p);
  return {m,cur,dim,day,left,st,cats,bc,tb,ts,tp,tc:bc.reduce((a,x)=>a+x.ci,0),unb:cats.filter(x=>!x.B).reduce((a,x)=>a+x.s,0)};
}
// a category as people think about it: how much is left, and only a word of warning when it matters
function simpleRow(x,mi){
  const over=x.s>x.B, paid=x.k==='paid';
  const v=paid?'✓ Paid':over?`${inr(x.s-x.B)} over`:`${inr(x.B-x.s)} left`;
  const note=x.k==='risk'?(x.cross&&mi?`may run out by ${x.cross} ${MN[mi-1]}`:`heading for ${inr(x.proj)}`):'';
  return `<div class="br2 ${x.k==='risk'?'warn':x.k}"><div class="b2h"><span class="nm"><i class="sw" style="background:${col(x.c)}"></i>${esc(x.c)}</span><b class="b2v">${v}</b></div><span class="t"><span class="f" style="width:${Math.min(100,x.B?x.s/x.B*100:0)}%"></span></span><small class="mute">${inr(x.s)} of ${inr(x.B)} spent${x.ci?` · includes ${inr(x.ci)} carried over`:''}${note?` · <span class="b2n">${note}</span>`:''}</small></div>`;
}
const kTxt=(x,M)=>x.k==='over'?`✕ Over by ${inr(x.s-x.B)}`:x.k==='risk'?(x.cross?`▲ On pace to go over by ${x.cross} ${MN[M.m-1]}`:`▲ Heading for ${inr(x.proj)}`):x.k==='warn'?`▲ ${Math.round(x.p*100)}% used`:x.k==='ok'?'✓ On track':x.k==='paid'?'✓ Paid':x.k==='none'?'No budget':'';
function ring(p,pace,cls){const r=42,C=2*Math.PI*r,f=Math.min(1,p);return `<svg viewBox="0 0 100 100" class="ring ${cls}" aria-hidden="true"><circle cx="50" cy="50" r="${r}" class="rt"/><circle cx="50" cy="50" r="${r}" class="rf" stroke-dasharray="${C*f} ${C}" transform="rotate(-90 50 50)"/>${pace!=null&&pace<1?`<line x1="50" y1="2" x2="50" y2="15" class="rp" transform="rotate(${pace*360} 50 50)"/>`:''}</svg>`}
function bhome(){
  const now=new Date(), m=sel||(now.getFullYear()===YEAR?now.getMonth()+1:12), M=bmodel(m);
  const lbl=`${MN[m-1]}${sel?'':' (this month)'}`;
  if(!M.tb){
    const est=SPEND.reduce((a,c)=>a+Math.ceil((usual(c,m)||0)/500)*500,0);
    $('bhome').innerHTML=`<div class="bempty"><h2>Set your monthly budget</h2><p class="mute" style="margin:6px 0 14px">Give each category a limit and the app tracks it every day: what's left, a safe amount per day, and a warning before a category goes over.</p><div class="row2"><button class="pri" id="bquick">Use my usual spend${est?` (${inr(est)})`:''}</button><a class="go" href="#budget">Set by hand ›</a></div></div>`;
    $('bquick').onclick=()=>{for(const c of SPEND){const u=usual(c,m);if(!bud.cats[c]&&u)bud.cats[c]=Math.ceil(u/500)*500}saveBudgets();render()};
    return;
  }
  const leftAmt=M.tb-M.ts, pace=M.cur?M.day/M.dim:null;
  const cls=M.ts>M.tb?'over':M.tp>M.tb*1.02?'risk':'ok';
  const safe=M.cur&&leftAmt>0?leftAmt/(M.left+1):0;
  $('bhome').innerHTML=`<div class="bhead"><div class="ringw" role="img" aria-label="${Math.round(M.ts/M.tb*100)}% of budget used">${ring(M.ts/M.tb,pace,cls)}<div class="rc"><b>${Math.round(M.ts/M.tb*100)}%</b><span>used</span></div></div>
    <div><div class="eyebrow">Budget · ${esc(lbl)}</div>
    <div class="big ${leftAmt>=0?'':'loss'}">${inr(Math.abs(leftAmt))} <span>${leftAmt>=0?'left':'over budget'}</span></div>
    <div class="mute s">of ${inr(M.tb)}${M.cur?` · ${M.left+1} day${M.left?'s':''} to go${leftAmt>0?` · about ${inr(safe)} a day`:''}`:''}</div>
    ${cls!=='ok'||M.cur?`<div class="verdict ${cls}">${cls==='over'?'Over budget':cls==='risk'?`At this pace you'll end ${inr(M.tp-M.tb)} over`:`On track to finish ${inr(M.tb-M.tp)} under`}</div>`:''}</div></div>
    <div class="blist2">${M.bc.slice(0,3).map(x=>simpleRow(x,m)).join('')}</div>
    <a class="go" href="#budget">See all ${M.bc.length} categor${M.bc.length>1?'ies':'y'} ›</a>`;
}
function bhistory(mc){
  const el=$('bhist');if(!el)return;
  const ms=[];for(let m=Math.max(1,mc-5);m<=mc;m++)ms.push(m);
  const cs=SPEND.filter(c=>ms.some(m=>eff(c,m)));
  if(!cs.length){el.innerHTML='<p class="mute">Set budgets to see how each month went.</p>';$('bhisth').textContent='';return}
  let over=0,cells=0;
  const rowsH=cs.map(c=>{let n=0,k=0;const td=ms.map((m,j)=>{const o=j<ms.length-4?' old':'',ci=eff(c,m)?carryIn(c,m):0,B=eff(c,m)+ci,s=mtot[ymOf(YEAR,m)+'|'+c]||0;if(!B)return `<td class="hc${o}">–</td>`;k++;cells++;const p=s/B;if(p>1){n++;over++}
      return `<td class="hc${o} ${p>1?'over':p>.9?'warn':'ok'}" data-tip="${tip(`${c} · ${MN[m-1]}\n${inr(s)} of ${inr(B)} (${Math.round(p*100)}%)${ci?`\nincl. ${inr(ci)} carried in`:''}`)}">${Math.round(p*100)}%${ci?'<i class="cdot"></i>':''}</td>`}).join('');
    const u=usual(c,mc+1>12?12:mc+1), sug=Math.ceil(u/500)*500;
    return `<tr><th><i class="sw" style="background:${col(c)}"></i>${esc(c)}<small class="mute">${n?`over in ${n} of ${k}`:'never over'}${sug&&Math.abs(sug-(+bud.cats[c]||0))>=500?` · usual ${inr(u)}`:''}</small></th>${td}</tr>`}).join('');
  $('bhisth').innerHTML=`Over budget in <b class="${over?'loss':'gain'}">${over} of ${cells}</b> category-months`;
  el.innerHTML=`<div class="hscroll"><table class="htab"><thead><tr><th></th>${ms.map((m,j)=>`<th class="${j<ms.length-4?'old':''}">${MN[m-1]}</th>`).join('')}</tr></thead><tbody>${rowsH}</tbody></table></div>`;
}
function setBudget(c,v){
  if(sel&&bscope==='month'){const k=ymKey(sel);(bud.months[k]??={})[c]=v}
  else{if(v)bud.cats[c]=v;else delete bud.cats[c];if(sel&&hasOv(c,sel))delete bud.months[ymKey(sel)][c]}
}
function fillAverages(){
  const mc=monthsCovered(), now=new Date(), full=now.getFullYear()===YEAR?Math.max(1,now.getMonth()):mc;
  const t={};for(const r of rows)if(spending(r)&&+r.date.slice(5,7)<=full){const c=catOf(r);t[c]=(t[c]||0)+mine(r)}
  let n=0;for(const c of SPEND)if(!bud.cats[c]&&t[c]){bud.cats[c]=Math.ceil(t[c]/full/500)*500;n++}
  saveBudgets();render();toast(n?`Filled ${n} budget${n>1?'s':''} from your ${full}-month average`:'No blank budgets to fill');
}
/* ---------- rules, recurring, food, savings, change, dues, export ---------- */
let rules={}, prefs={savingsGoal:30,salary:null,selfName:'',countReceived:false}, dues={items:[],at:0}, catCache=new Map();
const mkey=s=>String(s||'Unknown').replace(/[\s\d]+$/,'').replace(/\s+/g,' ').trim().toUpperCase()||'UNKNOWN';
const rkey=k=>k.replace(/[^A-Z0-9]+/g,'_').slice(0,120)||'UNKNOWN';
const baseCat=r=>{if(r.hand)return r.cat;const ru=rules[rkey(mkey(r.mer))];if(ru&&ru.d===r.d)return ru.cat;if(r.cat==='Other')return categorise({d:r.d,mer:r.mer||'',vpa:r.vpa||''});return r.cat};

function tidyUp(){
  const o={};for(const r of rows)if(r.d==='D'&&catOf(r)==='Other'&&!(marks[r.id]&&marks[r.id].cat)){const k=mkey(r.mer);const x=o[k]??={k,name:r.mer||'Unknown',v:0,n:0};x.v+=r.a;x.n++}
  const list=Object.values(o).sort((a,b)=>b.v-a.v), tot=list.reduce((a,x)=>a+x.v,0);
  $('tidyh').textContent=list.length?`Tidy up "Other": ${inr(tot)} across ${list.length} merchants`:'Tidy up "Other"';
  const opts=SPEND.filter(c=>c!=='Other').concat([INV,'Self transfer']);
  $('tidy').innerHTML=list.length?list.slice(0,tidyShown).map(x=>`<div class="li"><div><b>${esc(x.name)}</b><span class="s mute">${x.n} payment${x.n>1?'s':''} this year</span></div><span class="n">${inr(x.v)}</span><select data-rule="${esc(x.k)}" aria-label="Category for ${esc(x.name)}"><option value="">Move to…</option>${opts.map(c=>`<option>${esc(c)}</option>`).join('')}</select></div>`).join('')+(list.length>tidyShown?`<p><button id="tidymore">Show ${Math.min(20,list.length-tidyShown)} more</button></p>`:''):'<p class="mute">Nothing left in Other. Nice.</p>';
  const rl=Object.entries(rules).sort((a,b)=>a[1].name.localeCompare(b[1].name));
  $('rulelist').innerHTML=rl.length?`<p class="s mute" style="margin:14px 0 6px">Your merchant rules (${rl.length}). They never override a category you set on a single receipt.</p>`+rl.map(([id,x])=>`<span class="rchip">${esc(x.name)} → ${esc(x.cat)} <button class="lnk" data-unrule="${esc(id)}" aria-label="Remove rule for ${esc(x.name)}">✕</button></span>`).join(''):'';
}
let tidyShown=12;

function recurring(){
  const g={};
  const RECAT=new Set(['Subscriptions','Bills & utilities','Rent & home',INV,'Health & fitness','Sent to people','Other']);
  const from=`${YEAR-1}-10`,to=`${YEAR}-13`; // three earlier months, so January isn't empty
  for(const r of allRows){if(r.d!=='D'||fromHer(r)||r.date<from||r.date>to)continue;const c=catOf(r);if(!RECAT.has(c))continue;const k=mkey(r.mer);(g[k]??=[]).push(r)}
  const now=new Date(), out=[];
  for(const list of Object.values(g)){
    const ms=new Set(list.map(r=>r.date.slice(0,7)));if(ms.size<3)continue;
    const am=list.map(r=>r.a).sort((a,b)=>a-b), med=am[Math.floor(am.length/2)];
    const hits=list.filter(r=>Math.abs(r.a-med)<=Math.max(50,med*.2));const hm=new Set(hits.map(r=>r.date.slice(0,7)));
    if(hm.size<3||hits.length>hm.size*2)continue;
    const last=hits.reduce((a,r)=>r.ts>a.ts?r:a), days=(now-new Date(last.date+'T12:00:00'))/864e5;
    const typical=hits.reduce((a,r)=>a+r.a,0)/hits.length;
    const nx=new Date(last.date+'T12:00:00');nx.setMonth(nx.getMonth()+1);
    out.push({name:last.mer||'Unknown',cat:catOf(last),typical,months:hm.size,last:last.date,active:days<=45,next:`${nx.getFullYear()}-${pad(nx.getMonth()+1)}-${pad(nx.getDate())}`});
  }
  out.sort((a,b)=>b.active-a.active||b.typical-a.typical);
  const act=out.filter(x=>x.active), fixed=act.reduce((a,x)=>a+x.typical,0), inv=act.filter(x=>x.cat===INV).reduce((a,x)=>a+x.typical,0);
  $('rech').innerHTML=`<b>${inr(fixed)}</b> a month in regular charges <span class="mute s">(${act.length} active${inv?`, ${inr(inv)} of it investments`:''})${SAL?' · '+Math.round(fixed/SAL*100)+'% of salary':''}</span>`;
  $('rec').innerHTML=out.length?out.map(x=>`<div class="li ${x.active?'':'ex'}" data-tip="${tip(`${x.name}\nSeen in ${x.months} months · last ${fmtD(x.last)}${x.active?`\nNext expected around ${fmtD(x.next)}`:'\nNo charge in the last 45 days'}`)}"><div><b>${esc(x.name)}</b><span class="s mute">${x.active?`next ~${esc(fmtD(x.next))}`:'stopped?'} · ${x.months} months</span></div><span class="chip" style="--cc:${col(x.cat)}">${esc(x.cat)}</span><span class="n">${inr(x.typical)}</span></div>`).join(''):'<p class="mute">No repeating charges found yet.</p>';
}

const APPS=[['Swiggy',/swiggy(?! ?instamart)/],['Instamart',/instamart/],['Zomato',/zomato|eternal/],['Blinkit',/blinkit|blink commerce/],['Zepto',/zepto|kiranakart/],['BigBasket',/bigbasket|bb ?now/],['Pizza & QSR',/domino|pizza hut|kfc|mcdonald|burger king|eatsure|subway|faasos|behrouz/]];
const appOf=r=>{const s=((r.mer||'')+' '+(r.vpa||'')).toLowerCase();for(const [n,re] of APPS)if(re.test(s))return n;return null};
function food(mc){
  const by={},mon=MN.slice(0,mc).map(()=>({})),list=[];
  for(const r of rows){if(!counted(r))continue;const a=appOf(r);if(!a)continue;mon[+r.date.slice(5,7)-1][a]=(mon[+r.date.slice(5,7)-1][a]||0)+r.a;if(inMonth(r,sel))list.push([a,r])}
  for(const [a,r] of list){const o=by[a]??={v:0,n:0};o.v+=r.a;o.n++}
  const days=Math.max(1,daysIn()), wk=days/7, tot=list.reduce((s,[,r])=>s+r.a,0), n=list.length;
  const names=APPS.map(x=>x[0]).filter(a=>mon.some(m=>m[a]));
  const cc=i=>`var(--c${[1,3,2,4,5,7,6][i%7]})`;
  $('foodk').innerHTML=[['Spent',inr(tot)],['Orders',String(n)],['Orders per week',(n/wk).toFixed(1)],['Average order',n?inr(tot/n):'–']].map(([l,v])=>`<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div></div>`).join('');
  const mx=Math.max(1,...mon.map(m=>Object.values(m).reduce((a,b)=>a+b,0)));
  $('foodm').innerHTML=mon.map((m,i)=>{const t=Object.values(m).reduce((a,b)=>a+b,0);return `<div class="frow ${sel&&sel!==i+1?'ex':''}"><span>${MN[i]}</span><span class="stk">${names.map((a,j)=>m[a]?`<i style="width:${m[a]/mx*100}%;background:${cc(j)}" data-tip="${tip(`${MN[i]} · ${a}\n${inr(m[a])}`)}"></i>`:'').join('')}</span><span class="n">${t?inr(t):''}</span></div>`}).join('')+`<div class="legend">${names.map((a,j)=>`<span><i class="sw" style="background:${cc(j)}"></i>${esc(a)}</span>`).join('')}</div>`;
  $('fooda').innerHTML=hbars(Object.entries(by).sort((a,b)=>b[1].v-a[1].v).map(([a,o])=>({k:a,v:o.v,n:o.n,c:cc(names.indexOf(a)),tip:`${a}\n${o.n} orders · ${inr(o.v)}\n${inr(o.v/o.n)} per order`})),x=>`${inr(x.v)} <span class="mute">· ${x.n} orders</span>`);
}

function savings(mc){
  const goal=+prefs.savingsGoal||0;if(document.activeElement!==$('sgoal'))$('sgoal').value=goal;
  const ms=MN.slice(0,mc).map((n,i)=>{const s=stats(rows.filter(r=>inMonth(r,i+1)),salOf(i+1));return {n,i:i+1,rate:s.income?s.net/s.income*100:0,net:s.net,inv:s.inv,income:s.income}});
  const lo=Math.min(0,...ms.map(m=>m.rate)), hi=Math.max(100,goal,...ms.map(m=>m.rate)), span=hi-lo, z=-lo/span*100;
  const hit=ms.filter(m=>m.rate>=goal).length, avg=ms.reduce((a,m)=>a+m.rate,0)/ms.length;
  $('savh').innerHTML=`Average <b>${Math.round(avg)}%</b> saved · goal met in <b>${hit} of ${ms.length}</b> months`;
  $('sav').innerHTML=ms.map(m=>{const w=Math.abs(m.rate)/span*100,l=m.rate>=0?z:z-w;return `<div class="frow ${sel&&sel!==m.i?'ex':''}" data-tip="${tip(`${m.n} ${YEAR}\nKept ${inr(m.net)} of ${inr(m.income)} (${Math.round(m.rate)}%)\n${inr(m.inv)} of that went to investments`)}"><span>${m.n}</span><span class="stk sv"><i style="left:${l}%;width:${w}%;background:${m.rate<0?'var(--pink)':m.rate>=goal?'var(--good)':'var(--warn)'}"></i>${goal?`<b class="goal" style="left:${(goal-lo)/span*100}%"></b>`:''}${lo<0?`<b class="zero" style="left:${z}%"></b>`:''}</span><span class="n ${m.rate<0?'loss':''}">${Math.round(m.rate)}%</span></div>`}).join('');
}

function change(mc){
  const now=new Date(),curYr=now.getFullYear()===YEAR;let t=sel||(curYr?now.getMonth()+1:mc);
  if(t<2){$('chg').innerHTML='<p class="mute">January has no earlier month this year to compare with.</p>';$('chgh').textContent='Change from last month';return}
  // a month in progress is compared with the same days of the month before, not the whole month
  const cut=curYr&&t===now.getMonth()+1?now.getDate():0, inCut=r=>!cut||+r.date.slice(8)<=cut;
  const a=stats(rows.filter(r=>inMonth(r,t)&&inCut(r)),salOf(t)),b=stats(rows.filter(r=>inMonth(r,t-1)&&inCut(r)),salOf(t-1));
  $('chgh').textContent=cut?`1–${cut} ${MN[t-1]} vs 1–${cut} ${MN[t-2]}`:`${MN[t-1]} vs ${MN[t-2]}`;
  const cs=[...new Set([...Object.keys(a.cat),...Object.keys(b.cat)])].map(c=>({c,d:(a.cat[c]||0)-(b.cat[c]||0),cur:a.cat[c]||0,prev:b.cat[c]||0})).filter(x=>x.d).sort((x,y)=>Math.abs(y.d)-Math.abs(x.d)).slice(0,5);
  const mx=Math.max(1,...cs.map(x=>Math.abs(x.d))), td=a.spent-b.spent;
  $('chg').innerHTML=`<p style="margin:0 0 12px">${td?`<b class="${td>0?'loss':'gain'}">${inr(Math.abs(td))} ${td>0?'more':'less'}</b> than ${MN[t-2]}`:`Same as ${MN[t-2]}`} <span class="mute s">(${inr(b.spent)} → ${inr(a.spent)})</span></p>`+cs.map(x=>`<div class="drow" data-tip="${tip(`${x.c}\n${MN[t-2]}: ${inr(x.prev)}\n${MN[t-1]}: ${inr(x.cur)}`)}"><span class="nm"><i class="sw" style="background:${col(x.c)}"></i>${esc(x.c)}</span><span class="dv"><i class="${x.d>0?'up':'dn'}" style="width:${Math.abs(x.d)/mx*50}%"></i><b></b></span><span class="n ${x.d>0?'loss':'gain'}">${x.d>0?'▲ +':'▼ −'}${inr(Math.abs(x.d))}</span></div>`).join('');
}

function parseDue(m){
  const s=clean((m.subject||'')+' | '+(m.snippet||'')), D=istDate(m.date);
  let x;
  if(/ICICI Bank Credit Card Statement/i.test(s)){
    const card=(s.match(/Credit Card (XX\d{4})/i)||[])[1]||'';const dd=s.match(/Payment due by (\w+ \d{1,2}, \d{4})/i);
    const due=dd?new Date(dd[1]+' 12:00'):null;
    x={k:'ICICI '+card,name:'ICICI Amazon Pay card '+card,due:due&&!isNaN(due)?`${due.getFullYear()}-${pad(due.getMonth()+1)}-${pad(due.getDate())}`:'',total:num((s.match(/Total Amount Due:?\s*₹?\s*([\d,]+(?:\.\d+)?)/i)||[])[1]||NaN),min:num((s.match(/Minimum Amount Due:?\s*₹?\s*([\d,]+(?:\.\d+)?)/i)||[])[1]||NaN)};
  }else if(/Axis Bank .*Credit Card ending/i.test(s)){
    const card=(s.match(/ending (XX\d+)/i)||[])[1]||'';const mm=s.match(/Payment Due Date \(DD-MM-YYYY\)\s*([\d,.]+)\s*(Dr|Cr)\s*([\d,.]+)\s*(?:Dr|Cr)\s*(\d{2})\/(\d{2})\/(\d{4})/i);
    x={k:'Axis '+card,name:'Axis card '+card,due:mm?`${mm[6]}-${mm[5]}-${mm[4]}`:'',total:mm?(mm[2]==='Cr'?0:num(mm[1])):NaN,min:mm?num(mm[3]):NaN};
  }else if(/HSBC Credit Card statement/i.test(s)){
    const nm=(s.match(/statement \((.+?)\)/i)||[])[1]||'card';
    x={k:'HSBC '+nm,name:nm.replace(/\bHSBC\b\s*/i,'HSBC ').replace(/CREDIT CARD|CARD/gi,'').trim()+' card',due:'',total:NaN,min:NaN,locked:true};
  }else return null;
  x.stmt=D;x.url=String(m.viewUrl||'').startsWith('https://mail.google.com/')?m.viewUrl:'';x.id=m.id;return x;
}
const BANKS=['ICICI','HSBC','AXIS','HDFC','SBI','KOTAK'];
let paidMap=new Map();
function matchPayments(){
  paidMap=new Map();
  const items=[...(dues.items||[])].filter(x=>x.stmt).sort((a,b)=>(!a.due)-(!b.due)||((a.due||a.stmt)<(b.due||b.stmt)?-1:1));
  const pays=allRows.filter(r=>r.d==='D'&&catOf(r)==='Card bill payment').sort((a,b)=>a.date<b.date?-1:1);
  const used=new Set();
  for(const x of items){
    const bank=(BANKS.find(b=>new RegExp('\\b'+b+'\\b','i').test(x.k||x.name))||'').toUpperCase();
    const end=new Date(new Date((x.due||x.stmt)+'T12:00:00').getTime()+(x.due?5:25)*864e5).toISOString().slice(0,10);
    const cand=pays.filter(r=>!used.has(r.id)&&r.date>=x.stmt&&r.date<=end);
    const txt=r=>`${r.mer||''} ${String(r.vpa||'').split('@')[0]}`.toUpperCase(); // the @bank part of a UPI id is the payee's PSP, not the card
    let hit=cand.filter(r=>bank&&txt(r).includes(bank));
    if(!hit.length)hit=cand.filter(r=>!BANKS.some(b=>txt(r).includes(b)));
    if(!hit.length)continue;
    const known=x.total!=null&&!isNaN(x.total);
    if(!known){hit=hit.filter(r=>r.a>=500);if(!hit.length)continue;hit=[hit.reduce((m,r)=>r.a>m.a?r:m)]} // no amount on the statement: take the biggest payment
    const sum=hit.reduce((a,r)=>a+r.a,0);
    const sure=x.total!=null&&!isNaN(x.total)?sum>=x.total-1:bank&&hit.some(r=>txt(r).includes(bank));
    hit.forEach(r=>used.add(r.id));
    paidMap.set(x.k,{sum,date:hit[hit.length-1].date,sure,via:hit[hit.length-1].mer||''});
  }
}
function renderDues(){
  const now=new Date(),today=`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
  const it=[...(dues.items||[])].sort((a,b)=>(a.due||'9')<(b.due||'9')?-1:1);
  const dl=d=>Math.round((new Date(d+'T12:00:00')-new Date(today+'T12:00:00'))/864e5);
  const known=it.filter(x=>x.due&&dl(x.due)>=0&&x.total!=null&&!isNaN(x.total)&&!paidMap.has(x.k)).reduce((a,x)=>a+x.total,0);
  $('dueh').innerHTML=known?`<b>${inr(known)}</b> due on upcoming statements <span class="mute s">(where the email shows the amount)</span>`:it.length?'<span class="mute s">Latest statement from each card, from your statement emails</span>':'';
  $('dues').innerHTML=it.length?it.map(x=>{const n=x.due?dl(x.due):null,pd=paidMap.get(x.k);const st=pd?`<span class="gain">✓ ${pd.sure?'Paid':'Looks paid'}: ${inr(pd.sum)} on ${fmtD(pd.date)}${pd.sure?'':' · '+esc(pd.via)}</span>`:n==null?'':n<0?`<span class="mute">due date passed ${fmtD(x.due)}</span>`:n<=5?`<span class="loss">▲ due ${n?`in ${n} day${n===1?'':'s'}`:'today'}, ${fmtD(x.due)}</span>`:`due ${fmtD(x.due)} · ${n} days`;
    return `<div class="li"><div><b>${esc(x.name)}</b><span class="s mute">statement ${esc(fmtD(x.stmt))}${st?' · ':''}</span><span class="s">${st}</span></div><span class="s mute">${x.min!=null?'min '+inr(x.min):''}</span><span class="n">${x.total!=null?inr2(x.total):x.locked?(x.url?`<a href="${esc(x.url)}" target="_blank" rel="noopener">Locked PDF ↗</a>`:'In locked PDF'):'–'}</span></div>`}).join('')+`<p class="s mute" style="margin:10px 0 0">HSBC puts the amount and due date only inside a password-protected PDF, so those show the statement date and a link to the email.</p>`
    :`<p class="mute">${demo?'No outstanding statements in this sample.':db?'Card statements load on the next sync.':'Sign in to load card statements.'}</p>`;
}


function csvRows(){
  return filteredReceipts(rows.filter(r=>inMonth(r,sel))).sort((a,b)=>a.ts-b.ts);
}
const usualOf=r=>usualFor(catOf(r),prefs);
let partner=null, sent=new Set(); // the account I share splits with, {partner_id, name}, and the ids of rows I have sent
const her=(alone='her',after='')=>partner?partner.name+after:alone; // her name once she has joined
const forOf=r=>whoOf(marks[r.id],usualOf(r));
const mine=r=>myPart(r,marks[r.id],usualOf(r));
function filteredReceipts(list){
  const q=$('q').value.trim().toLowerCase(),fc=$('fcat').value,fd=$('fdir').value,fw=$('fwho').value,u=$('unf').checked;
  return list.filter(r=>(!q||(r.mer||'').toLowerCase().includes(q)||(r.via||'').toLowerCase().includes(q)||catOf(r).toLowerCase().includes(q)||String(r.a).includes(q.replace(/,/g,'')))&&(!fc||catOf(r)===fc)&&(!fd||r.d===fd)&&(!fw||(spending(r)&&forOf(r)===fw))&&(!u||(!isFiled(r)&&!EXCL.has(catOf(r)))));
}
function toCsv(list){const q=v=>{v=String(v??'');if(/^[=+\-@\t\r]/.test(v))v="'"+v;return /[",\n]/.test(v)?`"${v.replace(/"/g,'""')}"`:v};
  return ['Date,Merchant,Category,Paid via,Type,Amount (INR),Counted as spend,Filed,For,My share (INR)',...list.map(r=>[r.date,r.mer,catOf(r),r.via,r.d==='D'?'Debit':'Credit',r.a.toFixed(2),counted(r)?'Yes':'No',isFiled(r)?'Yes':'No',...(spending(r)?[forOf(r),mine(r).toFixed(2)]:['',''])].map(q).join(','))].join('\n')}
async function exportCsv(){
  const list=csvRows(),csv=toCsv(list),name=`expenses-${sel?ymKey(sel):YEAR}.csv`;
  saveFile(name,new Blob([csv],{type:'text/csv'}));$('expst').textContent=`${list.length} rows exported`;
}

/* ---------- render ---------- */
const kfmt=n=>{n=Math.round(n);const a=Math.abs(n);return '₹'+(a>=1e5?(n/1e5).toFixed(a>=1e6?0:1).replace(/\.0$/,'')+'L':a>=1e3?(n/1e3).toFixed(a>=1e4?0:1).replace(/\.0$/,'')+'k':n)};
const pad=n=>String(n).padStart(2,'0');
const fmtD=d=>d?+d.slice(8)+' '+MN[+d.slice(5,7)-1]:'';
// bank alerts shout merchant names in capitals: show them in Title Case, keeping short codes like UPI or HP
const nm=x=>{const t=String(x||'Unknown').trim();return /[a-z]/.test(t)?t:t.toLowerCase().replace(/(^|[\s/&.(-])([a-z])/g,(m,a,b)=>a+b.toUpperCase()).replace(/\b(Upi|Sip|Hp|Emi|Atm|Neft|Imps|Rtgs|Hdfc|Icici|Sbi|Ola|Act|Uk|Usa|Llp|Pvt|Ltd)\b/g,w=>w==='Pvt'||w==='Ltd'?w:w.toUpperCase())};
const syncedTxt=at=>{if(!at)return 'Not synced yet';const d=new Date(at),n=new Date();return 'Synced '+(d.toDateString()===n.toDateString()?d.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'}):d.toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}))};
const WD=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const REST='Everything else';
let colorOf={}, topCats=[];
function assignColors(){
  const t={};for(const r of rows)if(counted(r)){const c=catOf(r);t[c]=(t[c]||0)+r.a}
  const order=Object.entries(t).sort((a,b)=>b[1]-a[1]).map(x=>x[0]);
  colorOf={};order.forEach((c,i)=>colorOf[c]=i<7?`var(--c${i+1})`:'var(--c8)');
  topCats=order.slice(0,5);return order; // charts show the top 5 and group the rest
}
const col=c=>colorOf[c]||'var(--c8)';
const grp=c=>topCats.includes(c)?c:REST;
const tip=s=>esc(s);
const hbars=(items,fmt)=>{const m=Math.max(1,...items.map(x=>x.v));return items.length?items.map(x=>`<div class="hb ${x.cls||''}" data-tip="${tip(x.tip||'')}"><div class="hl"><span>${esc(x.k)}</span><span class="n">${fmt(x)}</span></div><div class="t"><span class="f" style="width:${x.v/m*100}%;${x.c?'background:'+x.c:''}"></span></div></div>`).join(''):'<p class="mute">Nothing here for this period.</p>'};
function daysIn(){
  const now=new Date(),isCurYr=now.getFullYear()===YEAR;
  if(sel===0){
    const end=isCurYr?Date.UTC(YEAR,now.getMonth(),now.getDate()+1):Date.UTC(YEAR+1,0,1);
    return (end-Date.UTC(YEAR,0,1))/864e5;
  }
  const n=new Date(YEAR,sel,0).getDate();
  return isCurYr&&now.getMonth()+1===sel?now.getDate():n;
}

const sign=r=>r.d==='C'?'+':r.by==='Her'?'':'−';
function overview(list,st,label,split){
  const hers=whoTotals(list.filter(r=>spending(r)&&fromHer(r)),marks,usualOf);
  const bins=Array(sel?daysIn():monthsCovered()).fill(0);
  for(const row of list) if(spending(row)){
    const i=Number(sel?row.date.slice(8):row.date.slice(5,7))-1;
    if(i>=0 && i<bins.length)bins[i]+=Math.round(mine(row)*100);
  }
  const max=Math.max(1,...bins);
  const bars=bins.map((v,i)=>{
    const day=sel?String(i+1):MN[i];
    const title=(sel?day+' '+MN[sel-1]:day)+' · '+inr2(v/100);
    const tick=i===0||i===bins.length-1||((i+1)%Math.ceil(bins.length/5)===0 && i>1 && i<bins.length-2);
    return `<div data-tip="${esc(title)}"><i style="height:${v/max*100}%"></i><small>${tick?day:''}</small></div>`;
  }).join('');
  $('overview').innerHTML=`
    <div class="ch"><h2>Your spending</h2><a href="#spend">Insights →</a></div>
    <strong>${inr2(split.mine+hers.mine)}</strong>
    ${split.hers?`<p class="paid">You paid ${inr2(split.paid)} in total. ${inr2(split.hers)} of it was ${esc(her('her','\u2019s'))} share.</p>`:''}
    ${hers.paid?`<p class="paid">${esc(her('She'))} paid ${inr2(hers.paid)}. ${inr2(hers.mine)} of it was your share.</p>`:''}
    <div class="hist" role="img" aria-label="Your ${sel?'daily':'monthly'} spending for ${label}">${bars}</div>
    <div class="summary"><div>Income<b>${inr2(st.income)}</b></div><div>Invested<b>${inr2(st.inv)}</b></div><div>Available<b>${inr2(st.left)}</b></div></div>
    ${!st.sal?'<a href="#more">Add salary to income →</a>':''}`;
  $('recent').innerHTML=[...list].sort((a,b)=>b.ts-a.ts).slice(0,5).map(r=>{
    const name=nm(r.mer)||'Unknown', category=catOf(r);
    return `<div class="transaction"><span style="--accent:${col(category)}">${esc(name[0].toUpperCase())}</span>
      <div><b>${esc(name)}</b><small>${esc(category)} · ${esc(dayLabel(r.date))}</small></div>
      <b class="${r.d==='C'?'gain':''}">${sign(r)}${inr2(r.a)}</b></div>`;
  }).join('')||`<p class="mute">No transactions in ${label}.</p>${!demo&&!prefs.gmail?'<a href="#more">Set up Gmail in More →</a>':''}`;
}

const whoName=w=>w==='Her'?her('Her'):w;
function whoCard(t){
  const usual=usualWho(prefs);
  $('whos').innerHTML=WHO.map(w=>`<button data-w="${w}" aria-label="${esc(whoName(w))}: ${inr2(t[w])} paid. Show these receipts">${esc(whoName(w))}<b>${inr2(t[w])}</b></button>`).join('');
  $('whodef').innerHTML=WHO.map(w=>`<option value="${w}" ${w===usual?'selected':''}>${esc(whoName(w))}</option>`).join('');
}

function render(){
  showNames();
  SAL=salOf(curMonth());for(const el of document.querySelectorAll('.salv'))el.textContent=inr(SAL);salView();
  catCache.clear();useCash(allRows,r=>!r.hand&&r.d==='D'&&catOf(r)==='Cash withdrawal');buildMonthTotals();matchPayments();
  const mc=monthsCovered();
  const order=assignColors();
  requestAnimationFrame(()=>{const b=$('months').querySelector('[aria-pressed=true]');if(b)b.scrollIntoView({block:'nearest',inline:'center'})});
  $('mpick').firstChild.textContent=sel===0?`${YEAR} so far `:`${new Date(YEAR,sel-1,1).toLocaleString('en-IN',{month:'long'})} ${YEAR} `;
  $('months').innerHTML=['Year',...MN].map((n,i)=>`<button data-m="${i}" aria-pressed="${i===sel}" ${i>mc?'disabled':''}>${n}</button>`).join('');
  const list=rows.filter(r=>inMonth(r,sel));
  const st=stats(list,sel===0?salSum(mc):salOf(sel));
  const prev=sel>1?stats(rows.filter(r=>inMonth(r,sel-1)),salOf(sel-1)):null;
  const pm=sel>1?MN[sel-2]:'';
  const label=sel===0?`Jan to ${MN[mc-1]} ${YEAR}`:`${MN[sel-1]} ${YEAR}`;
  const pl=st.net>=0;
  const split=whoTotals(list.filter(counted),marks,usualOf);
  overview(list,st,label,split);whoCard(split);
  /* KPIs */
  const dl=(cur,old,lowerIsGood)=>{if(!prev||!old)return '';const p=(cur-old)/old*100,up=p>=0,good=lowerIsGood?!up:up;return `<span class="delta ${good?'gain':'loss'}">${up?'▲':'▼'} ${Math.abs(Math.round(p))}% vs ${pm}</span>`};
  const m=s=>`<span class="delta mute">${esc(s)}</span>`;
  const rate=x=>x.income?Math.round(x.net/x.income*100)+'%':'–';
  const k=[ // the sentence above already gives spent and saved, so the tiles add what it doesn't
    ['Income',inr(st.income),'',m(`${inr(st.sal)} salary + ${inr(st.inc)} other`)+(st.recv?m(`${inr(st.recv)} from people not counted`):'')],
    ['Invested',inr(st.inv),'',dl(st.inv,prev&&prev.inv,false)||m('SIPs and funds')],
    ['Savings rate',rate(st),pl?'gain':'loss',prev?m(`${pm}: ${rate(prev)}`):m('of income kept')],
  ];
  $('kpis').innerHTML=k.map(([l,v,c,s])=>`<div class="kpi"><div class="l">${esc(l)}</div><div class="v ${c}">${esc(v)}</div>${s}</div>`).join('');

  /* facts */
  const sp=list.filter(counted), days=Math.max(1,daysIn());
  const byDay={},cnt={};for(const r of sp){byDay[r.date]=(byDay[r.date]||0)+r.a;cnt[r.date]=(cnt[r.date]||0)+1}
  const bd=Object.entries(byDay).sort((a,b)=>b[1]-a[1])[0];
  const mer={};for(const r of sp){const key=mkey(r.mer);const o=mer[key]??={k:r.mer||'Unknown',v:0,n:0,cats:{}};o.v+=r.a;o.n++;o.cats[catOf(r)]=1}
  const merch=Object.values(mer).sort((a,b)=>b.v-a.v);
  const now=new Date(),isCur=sel===now.getMonth()+1&&now.getFullYear()===YEAR;
  const noSpend=sel===0?null:days-Object.keys(byDay).length;
  const facts=[
    ['Spend per day',inr(st.spent/days)],
    ['Per payment',sp.length?inr(st.spent/sp.length):'–'],
    ['Payments',sp.length.toLocaleString('en-IN')],
    ['Biggest day',bd?`${fmtD(bd[0])} · ${inr(bd[1])}`:'–'],
    ['Top merchant',merch[0]?merch[0].k:'–'],
    ['Kept after investing',st.income?Math.round(st.left/st.income*100)+'%':'–'],
  ];
  if(noSpend!=null)facts.push(['No spend days',String(Math.max(0,noSpend))]);
  if(isCur)facts.push(['Month end at this pace',inr(st.spent/days*new Date(YEAR,sel,0).getDate())]);
  $('facts').innerHTML=facts.map(([a,b])=>`<div class="fact" title="${esc(b)}"><span class="mute">${esc(a)}</span><b>${esc(b)}</b></div>`).join('');

  $('rbadge').hidden=!st.unf;$('rbadge').textContent=st.unf>99?'99+':st.unf;
  // one section failing (an odd email, a missing field) must not leave the rest of the page blank
  const fails=[],guard=(n,f)=>{try{f()}catch(e){console.error(n,e);fails.push(n)}};
  guard('chart',()=>monthChart(mc));guard('donut',()=>donut(st,prev,label,pm));guard('budget',()=>budget(st,mc));
  guard('home budget',bhome);guard('history',()=>bhistory(mc));guard('carry',rollNote);
  guard('savings',()=>savings(mc));guard('change',()=>change(mc));guard('recurring',recurring);guard('dues',renderDues);
  guard('food',()=>food(mc));guard('tidy',tidyUp);guard('heat',()=>heat(order,mc));guard('calendar',()=>calendar(byDay,cnt,label));

  guard('lists',()=>{
  /* biggest */
  $('big').innerHTML=[...sp].sort((a,b)=>b.a-a.a).slice(0,5).map(r=>{const c=catOf(r);return `<div class="li"><div><b>${esc(nm(r.mer))}</b><span class="s mute">${esc(fmtD(r.date))} · ${esc(r.via)}</span></div><span class="chip" style="--cc:${col(c)}">${esc(c)}</span><span class="n">${inr(r.a)}</span></div>`}).join('')||'<p class="mute">Nothing spent in this period.</p>';

  /* merchants, via, weekday */
  $('merch').innerHTML=hbars(merch.slice(0,5).map(x=>({k:nm(x.k),v:x.v,n:x.n,c:col(Object.keys(x.cats)[0]),tip:`${x.k}\n${inr(x.v)} over ${x.n} payment${x.n>1?'s':''}\n${Object.keys(x.cats).join(', ')}`})),x=>`${inr(x.v)} <span class="mute">· ${x.n}×</span>`);
  const via={};for(const r of sp){const o=via[r.via||'Unknown']??={k:r.via||'Unknown',v:0,n:0};o.v+=r.a;o.n++}
  $('via').innerHTML=hbars(Object.values(via).sort((a,b)=>b.v-a.v).map(x=>({...x,tip:`${x.k}\n${inr(x.v)} · ${x.n} payments\n${Math.round(x.v/st.spent*100)}% of spend`})),x=>`${inr(x.v)} <span class="mute">· ${Math.round(x.v/st.spent*100)}%</span>`);
  const wt=[0,0,0,0,0,0,0],wo=[0,0,0,0,0,0,0];
  for(const r of sp)wt[(new Date(r.date+'T12:00:00').getDay()+6)%7]+=r.a;
  {const s=sel===0?new Date(YEAR,0,1):new Date(YEAR,sel-1,1);for(let i=0;i<days;i++){const d=new Date(s.getFullYear(),s.getMonth(),s.getDate()+i);wo[(d.getDay()+6)%7]++}}
  const wmax=Math.max(...wt.map((v,i)=>wo[i]?v/wo[i]:0));
  $('wday').innerHTML=hbars(WD.map((d,i)=>{const v=wo[i]?wt[i]/wo[i]:0;return {k:d,v,c:v===wmax&&v>0?'var(--pink)':'',tip:`${d}\n${inr(v)} average per ${d}\n${inr(wt[i])} total over ${wo[i]} ${d}s`}}),x=>inr(x.v));

  /* flow */
  const fl=[...Object.entries(st.flowC).map(([c,v])=>['C',c,v]),...Object.entries(st.flowD).map(([c,v])=>['D',c,v])].sort((a,b)=>b[2]-a[2]);
  $('flowsum').innerHTML=`Total credits <b class="gain">${inr(st.cr)}</b> · total debits <b class="loss">${inr(st.db)}</b> <span class="mute s">(bank alerts and entries you added, before excluding transfers)</span>`;
  $('flow').innerHTML=hbars(fl.map(([d,c,v])=>({k:(d==='C'?'+ ':'− ')+c,v,c:d==='C'?'var(--good)':'var(--pink)',cls:EXCL.has(c)?'ex':'',tip:`${d==='C'?'Credit':'Debit'} · ${c}\n${inr(v)}${EXCL.has(c)?'\nLeft out of spend and income':''}`})),x=>inr(x.v));
  $('rules').innerHTML=`<b>How "saved" is worked out</b><br>Income = ${inr(SAL)} salary a month + real credits (refunds, cashback, dividends${prefs.countReceived?', money from people':''}).${prefs.countReceived?'':' Money received from people is shown but not counted as income, since it is usually paying you back. Change that in More › Account.'} Spend = every card or account debit except card bill payments (the card spends are already counted), transfers between your own accounts, money you two settle, and investments. Faded rows are left out of both. Any actual salary credit is ignored so it isn't counted twice. Change a row's category below and the numbers update.`;

  });
  guard('shared',sharedView);
  guard('receipts',()=>{
  const cv=$('fcat').value;$('fcat').innerHTML='<option value="">All categories</option>'+CATS.map(c=>`<option ${c===cv?'selected':''}>${esc(c)}</option>`).join('');
  table(list,label);
  });
  if(fails.length)status(`Some sections couldn't be shown (${fails.join(', ')}). Your data is safe.`);
}

function monthChart(mc){
  const keys=[...topCats,REST];
  const mon=MN.slice(0,mc).map((n,i)=>{const g={};let t=0;for(const r of rows)if(inMonth(r,i+1)&&counted(r)){const k=grp(catOf(r));g[k]=(g[k]||0)+r.a;t+=r.a}return {n,i:i+1,g,t}});
  const W=Math.max(300,Math.round($('mchart').clientWidth||680)),H=W<500?230:270,L=44,B=26,T=22,R=8,ih=H-T-B,iw=W-L-R;
  const raw=Math.max(1,...mon.map(m=>salOf(m.i)*1.15),...mon.map(m=>m.t))*1.06;
  const st=[1e4,2e4,25e3,5e4,1e5,2e5,5e5].find(s=>raw/s<=5)||1e6, mx=Math.ceil(raw/st)*st;
  const y=v=>T+ih-v/mx*ih, slot=iw/mc, bw=Math.min(40,slot*.62);
  let s=`<svg class="mchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly spending by category, ${YEAR}">`;
  for(let v=0;v<=mx;v+=st)s+=`<line class="grid" x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end">${kfmt(v)}</text>`;
  for(const m of mon){
    const x0=L+slot*(m.i-1),x=x0+(slot-bw)/2;
    s+=`<g data-m="${m.i}" class="${sel&&sel!==m.i?'dim':''} ${sel===m.i?'on':''}" tabindex="0" role="button" aria-label="${m.n}: ${inr(m.t)}">`;
    s+=`<rect x="${x0}" y="${T}" width="${slot}" height="${ih}" fill="transparent" data-tip="${tip(`${m.n} ${YEAR}\nSpent ${inr(m.t)}\n${salOf(m.i)?'Salary '+inr(salOf(m.i)):'Salary not set'}`)}"/>`;
    let yy=y(0);
    for(const k of keys){const v=m.g[k];if(!v)continue;const h=v/mx*ih;
      s+=`<rect x="${x}" y="${yy-h}" width="${bw}" height="${Math.max(h-2,.8)}" rx="2" style="fill:${col(k===REST?'':k)}" data-tip="${tip(`${m.n} · ${k}\n${inr(v)}\n${Math.round(v/m.t*100)}% of the month`)}"/>`;yy-=h}
    if(slot>=44||sel===m.i)s+=`<text class="tl" x="${x+bw/2}" y="${yy-6}" text-anchor="middle">${m.t?kfmt(m.t):''}</text>`;
    s+=`<text class="ml" x="${x+bw/2}" y="${H-7}" text-anchor="middle">${slot<30?m.n[0]:m.n}</text></g>`;
  }
  for(const m of mon){
    const salary=salOf(m.i);
    if(!salary)continue;
    const x=L+slot*(m.i-1);
    s+=`<line class="sal" x1="${x}" x2="${x+slot}" y1="${y(salary)}" y2="${y(salary)}"/>`;
  }
  $('mchart').innerHTML=s+'</svg>';
  $('salLegend').hidden=!mon.some(m=>salOf(m.i));
  $('mlegend').innerHTML=keys.filter(k=>mon.some(m=>m.g[k])).map(k=>`<span><i class="sw" style="background:${col(k===REST?'':k)}"></i>${esc(k)}</span>`).join('');
}

function donut(st,prev,label,pm){
  $('cath').textContent='Where it went, '+label;
  const cs=Object.entries(st.cat).sort((a,b)=>b[1]-a[1]);
  if(!cs.length){$('donut').innerHTML='';$('clist').innerHTML='<p class="mute">Nothing spent in this period.</p>';return}
  const g={};for(const [c,v] of cs)g[grp(c)]=(g[grp(c)]||0)+v;
  const r=78,C=2*Math.PI*r;let off=0;
  let s=`<svg viewBox="0 0 200 200" role="img" aria-label="Spending share by category"><g transform="rotate(-90 100 100)">`;
  for(const k of [...topCats,REST]){const v=g[k];if(!v)continue;const len=v/st.spent*C;
    s+=`<circle cx="100" cy="100" r="${r}" fill="none" stroke-width="30" style="stroke:${col(k===REST?'':k)}" stroke-dasharray="${Math.max(len-2,.5)} ${C}" stroke-dashoffset="${-off}" data-tip="${tip(`${k}\n${inr(v)} · ${Math.round(v/st.spent*100)}%`)}"/>`;off+=len}
  s+=`</g><text x="100" y="96" text-anchor="middle" class="big">${kfmt(st.spent)}</text><text x="100" y="118" text-anchor="middle">spent</text></svg>`;
  $('donut').innerHTML=s;
  const rest=cs.slice(5),rv=rest.reduce((a,[,v])=>a+v,0);
  const li=[...cs.slice(0,5).map(([c,v])=>({k:c,v,cl:col(c)})),...(rv?[{k:`${REST} (${rest.length})`,v:rv,cl:'var(--c8)',t:rest.map(([c,v])=>`${c}: ${inr(v)}`).join('\n')}]:[])];
  $('clist').innerHTML=li.map(x=>`<div class="crow" data-tip="${tip(`${x.k}\n${inr(x.v)}${x.t?'\n'+x.t:prev?`\n${pm}: ${inr(prev.cat[x.k]||0)}`:''}`)}"><span class="nm"><i class="sw" style="background:${x.cl}"></i>${esc(x.k)}</span><span class="n">${inr(x.v)}</span><span class="n mute">${Math.round(x.v/st.spent*100)}%</span></div>`).join('');
}

function heat(order,mc){
  const M=MN.slice(0,mc);
  const data=order.map(c=>{const v=M.map((_,i)=>0);for(const r of rows)if(counted(r)&&catOf(r)===c)v[+r.date.slice(5,7)-1]+=r.a;return {c,v:v.slice(0,mc)}});
  const tot=M.map((_,i)=>data.reduce((a,d)=>a+d.v[i],0));
  let h=`<thead><tr><th>Category</th>${M.map((n,i)=>`<th class="r ${sel===i+1?'sel':''}" data-m="${i+1}" tabindex="0" role="button">${n}</th>`).join('')}<th class="r">Total</th><th class="r">Per month</th><th class="r">Budget</th></tr></thead><tbody>`;
  for(const d of data){const mx=Math.max(...d.v),t=d.v.reduce((a,b)=>a+b,0);
    h+=`<tr><th scope="row"><i class="sw" style="background:${col(d.c)}"></i>${esc(d.c)}</th>${d.v.map((v,i)=>{const B=avl(d.c,i+1),my=mtot[ymOf(YEAR,i+1)+'|'+d.c]||0;return `<td class="r c ${sel===i+1?'sel':''} ${B&&my>B?'ob':''}" style="--p:${v?Math.round(12+70*v/mx):0}%" data-tip="${tip(`${d.c} · ${M[i]}\n${inr(v)}${B?`\nYour share ${inr(my)} of ${inr(B)} budget${my>B?' · over by '+inr(my-B):''}`:''}`)}">${v?kfmt(v):'<span class="mute">·</span>'}</td>`}).join('')}<td class="r"><b>${kfmt(t)}</b></td><td class="r mute">${kfmt(t/mc)}</td><td class="r">${bud.cats[d.c]?kfmt(bud.cats[d.c]):'<span class="mute">–</span>'}</td></tr>`}
  const all=tot.reduce((a,b)=>a+b,0);
  h+=`</tbody><tfoot><tr><th>Total</th>${tot.map((v,i)=>`<td class="r ${v>salOf(i+1)?'loss':''}">${kfmt(v)}</td>`).join('')}<td class="r">${kfmt(all)}</td><td class="r">${kfmt(all/mc)}</td><td class="r">${(()=>{const b=SPEND.reduce((a,c)=>a+(+bud.cats[c]||0),0);return b?kfmt(b):'–'})()}</td></tr></tfoot>`;
  $('heat').innerHTML=h;
}

function calendar(byDay,cnt,label){
  const now=new Date(),today=`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
  const mx=Math.max(1,...Object.values(byDay));
  const p=v=>v?Math.round(15+75*Math.sqrt(v/mx)):0;
  const tp=(iso,v)=>tip(`${fmtD(iso)} ${YEAR}\n${v?inr(v)+' · '+cnt[iso]+' payment'+(cnt[iso]>1?'s':''):'No spending'}`);
  $('calh').textContent='Daily spend, '+label;
  const scale=`<div class="scale">Less ${[0,25,50,75,90].map(x=>`<i style="--p:${x}%"></i>`).join('')} More</div>`;
  if(sel){
    const n=new Date(YEAR,sel,0).getDate(),lead=(new Date(YEAR,sel-1,1).getDay()+6)%7;
    let h=`<div class="cal">${WD.map(d=>`<div class="wd">${d}</div>`).join('')}${'<div></div>'.repeat(lead)}`;
    for(let d=1;d<=n;d++){const iso=`${YEAR}-${pad(sel)}-${pad(d)}`,v=byDay[iso]||0;
      h+=`<div class="day ${iso>today?'fut':''}" style="--p:${p(v)}%" data-tip="${tp(iso,v)}"><span class="mute">${d}</span><b>${v?kfmt(v):''}</b></div>`}
    $('cal').innerHTML=h+'</div>'+scale;
  }else{
    const s=new Date(YEAR,0,1),lead=(s.getDay()+6)%7;let h='<div class="yr">'+'<i class="blank"></i>'.repeat(lead);
    for(let d=new Date(s);d.getFullYear()===YEAR;d.setDate(d.getDate()+1)){const iso=`${YEAR}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`,v=byDay[iso]||0;
      h+=`<i class="${iso>today?'fut':''}" style="--p:${p(v)}%" data-tip="${tp(iso,v)}"></i>`}
    $('cal').innerHTML=h+`</div><div class="yrm">${MN.map(m=>`<span>${m}</span>`).join('')}</div>`+scale;
  }
}

function dayLabel(d){
  const n=new Date(),t=`${n.getFullYear()}-${pad(n.getMonth()+1)}-${pad(n.getDate())}`,y=new Date(n.getFullYear(),n.getMonth(),n.getDate()-1),ys=`${y.getFullYear()}-${pad(y.getMonth()+1)}-${pad(y.getDate())}`;
  return d===t?'Today':d===ys?'Yesterday':new Date(d+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
}
const whoChip=(r,name)=>{
  const w=forOf(r);
  return `<span class="cchip" style="--cc:${w==='Me'?'var(--line)':'var(--pink)'}"><span>${esc(whoName(w))}</span>${r.theirs?'':`<select data-k="who" aria-label="Who ${esc(name)} was for">${WHO.map(x=>`<option value="${x}" ${x===w?'selected':''}>${esc(whoName(x))}</option>`).join('')}</select>`}</span>`};
let split=null; // the receipt being split: {id, a, mine, hers}, kept here so a background sync can't wipe it
const splitBox=(who,v,a)=>`<label>${who==='mine'?'Mine':esc(her('Hers'))} ₹<input type="number" data-part="${who}" min="0" max="${a}" step="0.01" inputmode="decimal" required value="${v}"></label>`;
const splitForm=s=>`<form class="split">${splitBox('mine',s.mine,s.a)}${splitBox('hers',s.hers,s.a)}<button class="p">Save</button><button type="button" data-nosplit>Cancel</button></form>`;
function table(list,label){
  const v=filteredReceipts(list);
  v.sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(b.ts||0)-(a.ts||0));
  const {paid:spent}=whoTotals(v.filter(counted),marks,usualOf),{mine:yours}=whoTotals(v.filter(spending),marks,usualOf);
  $('lh').textContent=`Receipts, ${label}`;
  $('lsum').textContent=v.length?`${v.length} item${v.length>1?'s':''} · ${inr2(spent)} paid${yours!==spent?` · ${inr2(yours)} yours`:''}`:'';
  let last='',h='';
  for(const r of v.slice(0,shown)){
    if(r.date!==last){last=r.date;h+=`<h3 class="rday">${esc(dayLabel(r.date))}</h3>`}
    const c=catOf(r),name=nm(r.mer);
    h+=`<div class="ri ${isFiled(r)?'filed':''} ${EXCL.has(c)?'ex':''}" data-id="${esc(r.id)}"><label class="fchk"><input type="checkbox" data-k="filed" ${isFiled(r)?'checked':''} aria-label="Filed: ${esc(name)}"><span></span></label><div class="rm"><b>${esc(name)}</b><span class="rmeta"><span class="cchip" style="--cc:${spending(r)?col(c):'var(--line)'}"><span>${esc(c)}</span><select data-k="cat" aria-label="Category for ${esc(name)}">${CATS.map(x=>`<option ${x===c?'selected':''}>${esc(x)}</option>`).join('')}</select></span>${spending(r)?whoChip(r,name):''}<span class="s mute">${esc(r.via)}</span>${r.hand&&!r.theirs?`<button class="lnk" data-edit aria-label="Edit ${esc(name)}">Edit</button>`:''}</span></div><div class="ra"><b class="${r.d==='C'?'cr':''}">${sign(r)}${inr2(r.a)}</b>${sent.has(r.id)&&partner?`<small class="mute">sent to ${esc(partner.name)}</small>`:''}${r.full!=null?`<small class="mute">left of ${inr2(r.full)}</small>`:''}${spending(r)?`${forOf(r)==='Me'?'':`<small class="mute">yours ${inr2(mine(r))}</small>`}${r.theirs?'':`<button class="splitb" data-split aria-label="Split ${esc(name)}">Split</button>`}`:''}</div>${split?.id===r.id?splitForm(split):''}</div>`;
  }
  const filtered=v.length!==list.length, part=document.activeElement?.dataset?.part;
  $('tb').innerHTML=h||`<div class="empty"><p class="mute">${list.length?'Nothing matches.':`No transactions in ${esc(label)}.`}</p>${filtered&&list.length?`<button id="clearf">Clear filters to see all ${list.length}</button>`:''}</div>`;
  if(part)$('tb').querySelector(`[data-part=${part}]`)?.focus();
  $('more').style.display=v.length>shown?'':'none';
}

/* ---------- events ---------- */
let mOpen=false;
const mShow=o=>{mOpen=o;$('mpanel').hidden=!o;$('mpick').setAttribute('aria-expanded',String(o))};
const pick=m=>{sel=m;shown=200;try{localStorage.setItem('ef-m',sel)}catch{}mShow(false);render()};
$('mpick').addEventListener('click',()=>{mShow(!mOpen);if(mOpen){const b=$('months').querySelector('[aria-pressed=true]');if(b)b.scrollIntoView({block:'nearest',inline:'center'})}});
$('months').addEventListener('click',e=>{const b=e.target.closest('button');if(b)pick(+b.dataset.m)});
for(const id of ['mchart','heat']){
  $(id).addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(b)pick(sel===+b.dataset.m?0:+b.dataset.m)});
  $(id).addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){const b=e.target.closest('[data-m]');if(b){e.preventDefault();pick(sel===+b.dataset.m?0:+b.dataset.m)}}});
}
let filterFrame;
['q','fcat','fdir','fwho','unf'].forEach(id=>$(id).addEventListener('input',()=>{
  shown=200;
  cancelAnimationFrame(filterFrame);
  filterFrame=requestAnimationFrame(()=>table(rows.filter(r=>inMonth(r,sel)),sel?MN[sel-1]+' '+YEAR:'Jan to '+MN[monthsCovered()-1]+' '+YEAR));
}));
$('tb').addEventListener('click',e=>{if(e.target.id!=='clearf')return;$('q').value='';$('fcat').value='';$('fdir').value='';$('fwho').value='';$('unf').checked=false;shown=200;render()});
$('whodef').addEventListener('change',e=>{prefs.whoDefault=e.target.value;render();if(db)db.doc('settings/prefs').set(prefs).catch(err=>status('Could not save that change: '+(err.code||err.message)))});
$('whos').addEventListener('click',e=>{const b=e.target.closest('button[data-w]');if(!b)return;$('q').value='';$('fcat').value='';$('fdir').value='';$('fwho').value=b.dataset.w;$('unf').checked=false;shown=200;render();location.hash='#receipts'});
$('topseg').addEventListener('click',e=>{const b=e.target.closest('button[data-v]');if(!b)return;for(const x of $('topseg').children)x.setAttribute('aria-pressed',String(x===b));$('big').hidden=b.dataset.v!=='pay';$('merch').hidden=b.dataset.v!=='mer'});
$('brows').addEventListener('click',e=>{const b=e.target.closest('button[data-step]');if(!b)return;const c=b.dataset.c,i=$('brows').querySelector(`input[data-c="${CSS.escape(c)}"]`);const v=Math.max(0,(Math.round(+i.value||0))+(+b.dataset.step));setBudget(c,v);$('bsaved').textContent='Saving…';saveBudgets();render()});
$('brows').addEventListener('change',e=>{const i=e.target.closest('input[data-c]');if(!i)return;const v=Math.max(0,Math.round(+i.value||0));setBudget(i.dataset.c,v);$('bsaved').textContent='Saving…';saveBudgets();render()});
$('bfill').addEventListener('click',fillAverages);
$('bedit').addEventListener('click',()=>{bedit=!bedit;render();if(!bedit&&$('bsaved').textContent==='Saved')toast('Budgets saved')});
$('binfo').addEventListener('click',()=>{const h=$('bhelp');h.hidden=!h.hidden;$('binfo').setAttribute('aria-expanded',String(!h.hidden))});
$('brows').addEventListener('click',e=>{if(e.target.closest('[data-add]')){bedit=true;render();$('brows').querySelector('input[data-c]:placeholder-shown')?.focus()}});
$('broll').addEventListener('change',e=>{const on=e.target.checked;if(!bud.roll){const d=new Date(),p=new Date(d.getFullYear(),d.getMonth()-1,1);bud.roll={off:{},since:ymOf(p.getFullYear(),p.getMonth()+1)}}bud.roll.on=on;$('bsaved').textContent='Saving…';saveBudgets();render();toast(on?'Unused budget now carries over to next month':'Carry over is off')});
$('brows').addEventListener('click',e=>{const b=e.target.closest('button[data-roll]');if(!b)return;const c=b.dataset.roll,off=bud.roll.off??={};if(off[c])delete off[c];else off[c]=1;$('bsaved').textContent='Saving…';saveBudgets();render();toast(off[c]?`${c}: unused budget no longer carries over`:`${c}: unused budget carries over`)});
function rollNote(){
  const el=$('rollnote'),d=new Date();
  if(d.getFullYear()!==YEAR||d.getMonth()<1){el.hidden=true;return}
  const m=d.getMonth()+1,key=ymOf(YEAR,m),its=SPEND.map(c=>({c,v:avl(c,m)-eff(c,m)})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v);
  let seen='';try{seen=localStorage.getItem('ef-rollseen')||''}catch{}
  if(!its.length||seen===key){el.hidden=true;return}
  const tot=its.reduce((a,x)=>a+x.v,0);
  el.hidden=false;
  el.innerHTML=`<span class="rico" aria-hidden="true">↻</span><div><b>${inr(tot)} left over from ${MN[m-2]} added to this month</b><span class="s mute">${its.slice(0,4).map(x=>`${esc(x.c)} +${inr(x.v)}`).join(' · ')}${its.length>4?` · ${its.length-4} more`:''}</span></div><button class="x" id="rollx" aria-label="Dismiss">✕</button>`;
  $('rollx').onclick=()=>{try{localStorage.setItem('ef-rollseen',key)}catch{}el.hidden=true};
}
function toast(msg){const t=$('toast');t.textContent=msg;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>t.hidden=true,2600)}
$('exp').addEventListener('click',exportCsv);
$('sgoal').addEventListener('change',e=>{prefs.savingsGoal=Math.max(0,Math.min(90,+e.target.value||0));render();if(db)db.doc('settings/prefs').set(prefs).catch(err=>status('Could not save goal: '+(err.code||err.message)))});
$('tidy').addEventListener('change',async e=>{const s=e.target.closest('select[data-rule]');if(!s||!s.value)return;const k=s.dataset.rule,id=rkey(k),r=rows.find(x=>mkey(x.mer)===k);rules[id]={cat:s.value,d:'D',name:r?r.mer:k,key:k,at:Date.now()};render();if(db)try{await db.doc('rules/'+id).set(rules[id])}catch(err){status('Could not save rule: '+(err.code||err.message))}});
$('tidy').addEventListener('click',e=>{if(e.target.id==='tidymore'){tidyShown+=20;render()}});
$('rulelist').addEventListener('click',async e=>{const b=e.target.closest('button[data-unrule]');if(!b)return;const id=b.dataset.unrule;delete rules[id];render();if(db)try{await db.doc('rules/'+id).delete()}catch(err){status('Could not remove rule: '+(err.code||err.message))}});
$('bscope').addEventListener('click',e=>{const b=e.target.closest('button[data-s]');if(b){bscope=b.dataset.s;render()}});
$('brows').addEventListener('click',e=>{const b=e.target.closest('button[data-reset]');if(!b||!sel)return;e.preventDefault();const o=bud.months[ymKey(sel)];if(o)delete o[b.dataset.reset];$('bsaved').textContent='Saving…';saveBudgets();render()});
$('moreb').addEventListener('click',()=>{shown+=200;render()});
async function saveMark(id,m,shared){ // shared: this change says whose expense it is, so it goes to my partner too
  if(shared&&partner&&catOf(allRows.find(r=>r.id===id))!=='Cash withdrawal')m.share=true; // cash is shared by adding what it bought
  marks[id]=m;render();
  if(db){try{await db.doc('marks/'+id).set(m);if(await sendSplit(id))render()}catch(err){status('Could not save that change: '+(err.code||err.message))}}
}
$('tb').addEventListener('change',e=>{
  const el=e.target,id=el.closest('[data-id]')?.dataset.id;if(!id||!el.dataset.k)return;
  const m={...(marks[id]||{})};
  if(el.dataset.k==='filed')m.filed=el.checked;
  else if(el.dataset.k==='who'){m.who=el.value;delete m.mine}
  else m.cat=el.value;
  saveMark(id,m,el.dataset.k==='who'||m.cat===SETTLE);
});
$('tb').addEventListener('click',e=>{
  if(e.target.closest('[data-nosplit]')){split=null;render();return}
  if(!e.target.closest('[data-split]'))return;
  const id=e.target.closest('[data-id]').dataset.id,r=rows.find(x=>x.id===id),m=mine(r);
  split={id,a:r.a,mine:m,hers:Math.round((r.a-m)*100)/100};render();
  $('tb').querySelector('[data-part=mine]').select();
});
$('tb').addEventListener('input',e=>{
  const p=e.target.dataset.part;if(!p)return;
  const o=p==='mine'?'hers':'mine',v=e.target.value;
  split[p]=v;split[o]=v===''?'':Math.round((split.a-v)*100)/100; // the other box takes the rest
  $('tb').querySelector(`[data-part=${o}]`).value=split[o];
});
$('tb').addEventListener('keydown',e=>{if(e.key==='Escape'&&e.target.dataset.part){split=null;render()}});
$('tb').addEventListener('submit',e=>{e.preventDefault();const {id,a,mine:m}=split;split=null;saveMark(id,splitMark(marks[id],a,+m),true)});
{const T=$('tip');
let tt=null;
const showTip=e=>{const t=e.target.closest&&e.target.closest('[data-tip]');if(!t||!t.dataset.tip){T.hidden=true;return}
  T.innerHTML=t.dataset.tip.split('\n').map((l,i)=>i?`<div>${esc(l)}</div>`:`<b>${esc(l)}</b>`).join('');T.hidden=false;
  const x=Math.min(e.clientX+14,innerWidth-T.offsetWidth-8),y=e.clientY+18+T.offsetHeight>innerHeight?e.clientY-T.offsetHeight-12:e.clientY+18;
  T.style.left=Math.max(8,x)+'px';T.style.top=Math.max(8,y)+'px'};
document.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')showTip(e)});
document.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'){showTip(e);clearTimeout(tt);tt=setTimeout(()=>T.hidden=true,2600)}});
addEventListener('scroll',()=>{if(!T.hidden)T.hidden=true},{passive:true});
document.addEventListener('pointerleave',()=>T.hidden=true);}
/* ---------- expenses added by hand, and who owes whom ---------- */
const today=()=>{const d=new Date();return `${ymOf(d.getFullYear(),d.getMonth()+1)}-${pad(d.getDate())}`};
const effectOf=r=>effect(r,marks[r.id],usualOf(r),catOf(r));
// Entries typed in and Settle up rows always count. Bank expenses count from the date chosen, and cash withdrawn
// isn't a shared expense until it is labelled.
// Once she has joined, only what one of us sent counts, so both phones show the same balance.
const inBalance=r=>(catOf(r)===SETTLE||spending(r))&&(r.hand||!!marks[r.id]?.share||!partner&&(catOf(r)===SETTLE||!!prefs.oweSince&&r.date>=prefs.oweSince&&(catOf(r)!=='Cash withdrawal'||!!marks[r.id]?.who)));
let owed=0;
function sharedView(){
  const list=allRows.filter(inBalance).map(r=>({r,e:effectOf(r)})).filter(x=>x.e).sort((a,b)=>a.r.date<b.r.date?1:a.r.date>b.r.date?-1:b.r.ts-a.r.ts);
  owed=total(list.map(x=>x.e));
  $('owed').textContent=owed>0?`${her('She')} owes you ${inr2(owed)}`:owed<0?`You owe ${her()} ${inr2(-owed)}`:list.length?"You're settled up":'Nothing to settle yet';
  $('settle').hidden=!owed;
  $('owestart').hidden=!!partner||!!prefs.oweSince;$('owefrom').hidden=!!partner||!prefs.oweSince;
  $('alone').hidden=!!partner;$('joined').hidden=!partner;$('invite').hidden=demo||!!partner||!canShare;$('linked').hidden=!partner;
  if(document.activeElement!==$('owesince')){$('owesince').max=today();$('owesince').value=prefs.oweSince||''}
  $('oweh').textContent=list.length>50?`Latest 50 of ${list.length}`:'';
  $('owelist').innerHTML=list.slice(0,50).map(({r,e})=>`<div class="li" data-id="${esc(r.id)}"><div><b>${esc(nm(r.mer))}</b><span class="s mute">${esc(fmtD(r.date))} · ${catOf(r)===SETTLE?'Settle up':`${fromHer(r)?esc(her('she')):'you'} paid ${inr2(r.a)}`}${r.hand&&!r.theirs?` · <button class="lnk" data-edit aria-label="Edit ${esc(nm(r.mer))}">Edit</button>`:''}</span></div><span class="n ${e>0?'gain':'loss'}">${e>0?'+':'−'}${inr2(Math.abs(e))}</span></div>`).join('')||'<p class="mute">Add an expense either of you paid for, and its split changes the balance.</p>';
}
$('owestart').addEventListener('click',()=>{prefs.oweSince=today();render();savePrefs()});
$('owesince').addEventListener('change',e=>{prefs.oweSince=e.target.value;render();savePrefs()});

let hand=null; // the entry open in the form: {id, old row if it is being edited, whether the split was typed}
const HF=$('handf').elements;
HF.cat.innerHTML=SPEND.filter(c=>c!=='Cash withdrawal').concat(SETTLE).map(c=>`<option>${esc(c)}</option>`).join('');
const less=(a,b)=>Math.round((a-b)*100)/100;
function handForm(old,preset={}){
  hand={id:old?.id??'hand-'+crypto.randomUUID(),old,typed:!!old};
  const v=old?{a:old.a,mer:old.mer,cat:catOf(old),by:old.by||'Me',date:old.date,mine:mine(old),hers:less(old.a,mine(old))}:{a:'',mer:'',cat:'Groceries',by:'Me',date:today(),mine:'',hers:'',...preset};
  for(const k in v)HF[k].value=v[k];
  HF.date.max=today();
  $('handh').textContent=old?'Edit':v.cat===SETTLE?'Settle up':'Add an expense';$('handdel').hidden=!old;$('handerr').textContent='';
  if(!prefs.gmail&&!demo)HF.by.options[0].textContent='Me';
  handSettle();$('hand').showModal();
}
function handSettle(){
  const s=HF.cat.value===SETTLE,o=HF.by.options[1];
  o.hidden=o.disabled=!!partner&&!s&&hand.old?.by!=='Her'; // she adds what she paid from her own phone
  if(o.disabled)HF.by.value='Me';
  $('handmer').hidden=$('handsplit').hidden=s;HF.mer.required=HF.mine.required=HF.hers.required=!s;$('handtip').hidden=!s;
}
$('handf').addEventListener('input',e=>{
  const k=e.target.name,a=+HF.a.value;
  if(k==='cat')handSettle();
  if(k==='mine'||k==='hers'){hand.typed=true;const o=k==='mine'?'hers':'mine';HF[o].value=e.target.value===''?'':less(a,e.target.value)}
  else if(k==='a'||k==='cat'&&!hand.typed){
    HF.mine.value=!a?'':hand.typed?Math.min(+HF.mine.value,a):myPart({a},null,usualFor(HF.cat.value,prefs));
    HF.hers.value=!a?'':less(a,HF.mine.value);
  }
});
document.addEventListener('click',e=>{
  if(e.target.closest('[data-hand]'))handForm(null);
  else if(e.target.closest('[data-edit]')){const id=e.target.closest('[data-id]').dataset.id;handForm(allRows.find(r=>r.id===id))}
});
$('settle').addEventListener('click',()=>handForm(null,{cat:SETTLE,a:Math.abs(owed),by:owed>0?'Her':'Me'}));
$('handcancel').addEventListener('click',()=>$('hand').close());
async function handSave(work,done){ // the form stays open, with what was typed, until the change is stored
  if(!db)return;
  const btns=$('handf').querySelectorAll('button');for(const b of btns)b.disabled=true;
  try{await work();$('hand').close();applyYear();render();toast(done)}
  catch(err){$('handerr').textContent='Could not save: '+(err.code||err.message)}
  finally{for(const b of btns)b.disabled=false}
}
$('handf').addEventListener('submit',e=>{
  e.preventDefault();
  const {id,old}=hand,a=less(HF.a.value,0),cat=HF.cat.value,by=HF.by.value,hers=by==='Her',date=HF.date.value,s=cat===SETTLE;
  const row={date,ts:Date.parse(date+'T12:00:00'),d:s&&hers?'C':'D',a,mer:s?(hers?her('She')+' paid you back':`You paid ${her()} back`):HF.mer.value.trim(),cat,by,via:hers?her('She')+' paid':prefs.gmail||demo?'Cash':'Added by hand'};
  const {cat:_,...rest}=marks[id]??{},mark=s?rest:splitMark(rest,a,+HF.mine.value); // the category lives on the row
  handSave(async()=>{
    await db.doc('marks/'+id).set(mark); // first, so a failure here leaves no entry behind
    await db.doc('hand/'+id).set(row);
    marks[id]=mark;allRows=allRows.filter(r=>r.id!==id).concat({...row,id,hand:true});
    await sendSplit(id);
  },old?'Saved':s?'Settled':'Expense added');
});
$('handdel').addEventListener('click',()=>{
  const {id}=hand;
  handSave(async()=>{await unsend(id);await db.doc('hand/'+id).delete();allRows=allRows.filter(r=>r.id!==id);await db.doc('marks/'+id).delete();delete marks[id]},'Deleted');
});
/* ---------- sharing splits with her account: only the `splits` table is ever visible to both ---------- */
let canShare=false, received='[]', me=null;
const check=({data,error})=>{if(error)throw error;return data};
async function loadShared(){
  if(demo)return false;
  const {data:p,error}=await sb.from('partners').select('partner_id,name').maybeSingle();
  if(error?.code==='PGRST205'||error?.code==='42P01')return false; // the database has no sharing tables yet
  if(error)throw error;
  const all=[];
  for(let from=0;;from+=1000){const d=check(await sb.from('splits').select('*').order('from_user').order('id').range(from,from+999));all.push(...d);if(d.length<1000)break}
  const mineIds=all.filter(s=>s.from_user===me).map(s=>s.id);
  const list=all.filter(s=>s.from_user!==me&&(!p||s.from_user===p.partner_id));
  const now=JSON.stringify([p,mineIds,list]);
  if(canShare&&now===received)return false;
  canShare=true;received=now;partner=p;sent=new Set(mineIds);
  allRows=allRows.filter(r=>!r.theirs);
  for(const s of list){const {row,mark}=fromSplit(s,her('She'),SPEND);allRows.push(row);marks[row.id]={...marks[row.id],who:undefined,mine:undefined,...mark}}
  return true;
}
const splitOf=r=>toSplit(r,marks[r.id],usualOf(r),catOf(r),spending(r));
const put=list=>sb.from('splits').upsert(list.map(x=>({...x,from_user:me,to_user:partner.partner_id})),{onConflict:'from_user,id'}).then(check);
async function unsend(id){if(sent.has(id)){check(await sb.from('splits').delete().eq('from_user',me).eq('id',id));sent.delete(id)}}
async function sendSplit(id){ // true if what is sent changed
  const r=allRows.find(x=>x.id===id),x=r&&partner&&splitOf(r);
  if(x){await put([x]);sent.add(id);return true}
  if(!partner||!sent.has(id))return false;
  await unsend(id);return true;
}
async function sendMissing(){ // entries from before she joined, and any that failed to send
  if(!partner)return;
  const list=allRows.filter(r=>!sent.has(r.id)).map(splitOf).filter(Boolean);
  if(list.length){await put(list);for(const x of list)sent.add(x.id)}
}
async function refreshShared(){
  if(!db||demo||document.hidden||$('hand').open)return;
  try{const had=!!partner;if(await loadShared()){if(!had)await sendMissing();applyYear();render()}}catch(err){console.error(err)}
}
document.addEventListener('visibilitychange',refreshShared);
setInterval(refreshShared,60000);
function showNames(){for(const el of document.querySelectorAll('[data-her]')){el.dataset.alone??=el.textContent;el.textContent=partner?partner.name+el.dataset.her:el.dataset.alone}}

$('mkinvite').addEventListener('click',async()=>{
  $('mkinvite').disabled=true;$('inverr').textContent='';
  try{
    const code=check(await sb.rpc('new_invite',{p_name:$('invname').value}));
    $('invlink').value=`${location.origin}${location.pathname}?invite=${code}`;$('invout').hidden=false;$('mkinvite').textContent='Make a new link';
  }catch(err){$('inverr').textContent='Could not make the link: '+err.message}
  finally{$('mkinvite').disabled=false}
});
$('invsend').addEventListener('click',async()=>{
  const url=$('invlink').value;
  try{if(navigator.share)await navigator.share({title:'Expense filer',text:'Join me to share expenses',url});else{await navigator.clipboard.writeText(url);toast('Link copied')}}
  catch(err){if(err.name!=='AbortError')$('invlink').select()}
});
$('unlink').addEventListener('click',async()=>{
  const b=$('unlink');
  if(!b.classList.contains('sure')){b.classList.add('sure');b.textContent='Tap again to stop sharing';setTimeout(()=>{b.classList.remove('sure');b.textContent='Stop sharing'},3500);return}
  try{check(await sb.rpc('unlink_partner'));await loadShared();applyYear();render();toast('Sharing stopped')}
  catch(err){status('Could not stop sharing: '+err.message)}
});
// An invite link is remembered through sign in, which drops it from the address.
let invite=null;
{
  const q=new URLSearchParams(location.search);
  try{if(q.has('invite')){localStorage.setItem('ef-invite',q.get('invite'));history.replaceState(null,'',location.pathname)}invite=localStorage.getItem('ef-invite')}catch{invite=q.get('invite')}
  if(invite)$('llead').textContent='You are invited to share expenses. Sign in to join. Only what you split together is shared.';
}
function endInvite(){invite=null;try{localStorage.removeItem('ef-invite')}catch{}$('join').close()}
$('joinno').addEventListener('click',()=>{endInvite();if(!prefs.gmail&&!prefs.onbSkipped)openOnb()});
$('join').addEventListener('cancel',e=>{e.preventDefault();$('joinno').click()});
$('joinf').addEventListener('submit',async e=>{
  e.preventDefault();$('joinerr').textContent='';
  const btn=e.submitter;if(btn)btn.disabled=true;
  try{
    check(await sb.rpc('accept_invite',{p_code:invite,p_name:$('joinname').value}));
    endInvite();
    if(!prefs.gmail&&!prefs.onbSkipped){prefs.onbSkipped=true;savePrefs()} // Gmail is optional for her; More has it
    await loadShared();await sendMissing();applyYear();render();location.hash='#shared';toast(`You now share splits with ${her()}`);
  }catch(err){$('joinerr').textContent=err.message}
  finally{if(btn)btn.disabled=false}
});
/* ---------- tabs ---------- */
const VIEWS=['home','budget','spend','receipts','shared','more'];
function route(){const h=location.hash.slice(1),v=VIEWS.includes(h)?h:'home';
  for(const el of document.querySelectorAll('.view'))el.classList.toggle('on',el.dataset.view===v);
  for(const a of document.querySelectorAll('#tabs a'))a.toggleAttribute('aria-current',a.dataset.t===v),a.dataset.t===v?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current');
  scrollTo(0,0);if(v==='spend')monthChart(monthsCovered());}
addEventListener('hashchange',route);
const mro=new ResizeObserver(()=>{if($('mchart').clientWidth)monthChart(monthsCovered())});mro.observe($('mchart'));

/* ---------- salary: one amount per month, kept as a history of changes ---------- */
// prefs.salaryHist = {'YYYY-MM': amount} where each amount applies from that month on.
// prefs.salary stays the latest amount (onboarding and older data use it).
const nowYm=()=>{const d=new Date();return ymOf(d.getFullYear(),d.getMonth()+1)};
const salBase=()=>+prefs.salary>0?+prefs.salary:0;
function salFrom(hist,base,ym){let best=null;for(const k in hist)if(k<=ym&&(best===null||k>best))best=k;return best===null?base:+hist[best]}
const salOf=m=>salFrom(prefs.salaryHist||{},salBase(),ymOf(YEAR,m));
const salSum=mc=>{let t=0;for(let m=1;m<=mc;m++)t+=salOf(m);return t};
const curMonth=()=>{const d=new Date();return d.getFullYear()===YEAR?d.getMonth()+1:12};
const salSet=()=>+prefs.salary>0||Object.keys(prefs.salaryHist||{}).length>0;
// the history a save would produce: from this month on, or for the whole of the year on screen
function salPlan(v,scope){
  const h={...(prefs.salaryHist||{})};
  if(!Object.keys(h).length)h['0000-01']=salBase(); // keep what earlier months used
  const from=scope==='year'?ymOf(YEAR,1):nowYm();
  for(const k of Object.keys(h))if(k>=from&&(scope!=='year'||k<=ymOf(YEAR,12)))delete h[k]; // later changes are replaced
  h[from]=v;
  return h;
}

/* ---------- storage ---------- */
const reEsc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function applyPrefs(){
  SAL=salOf(curMonth());
  const n=String(prefs.selfName||'').trim().toLowerCase();
  SELF=n.length>=3?new RegExp(reEsc(n)):/(?!)/;
  catCache.clear();
  for(const el of document.querySelectorAll('.salv'))el.textContent=inr(SAL);
  salView();
  if(document.activeElement!==$('pself'))$('pself').value=prefs.selfName||'';
  $('precv').checked=!!prefs.countReceived;
}
function applyYear(){
  const ys=[...new Set([new Date().getFullYear(),...allRows.map(r=>+r.date.slice(0,4))])].sort((a,b)=>b-a);
  if(!ys.includes(YEAR))YEAR=ys[0];
  if(sel>monthsCovered()||sel<0)sel=monthsCovered();
  rows=allRows.filter(r=>+r.date.slice(0,4)===YEAR);
  $('yrrow').hidden=ys.length<2;
  $('yr').innerHTML=ys.map(y=>`<option value="${y}"${y===YEAR?' selected':''}>${y}</option>`).join('');
  catCache.clear();
}
$('yr').addEventListener('change',e=>{YEAR=+e.target.value;try{localStorage.setItem('ef-y',YEAR)}catch{}applyYear();render()});
async function loadDb(){
  const t=setTimeout(()=>status('Still loading saved data…'),10000);
  try{
    const [ms,mk,hd]=await Promise.all([db.collection('months').get(),db.collection('marks').get(),db.collection('hand').get()]);
    clearTimeout(t);
    allRows=[];for(const d of ms.docs){const x=d.data();if(x&&Array.isArray(x.rows))allRows.push(...x.rows)}
    for(const d of hd.docs)allRows.push({...d.data(),id:d.id,hand:true});
    marks={};for(const d of mk.docs)marks[d.id]=d.data();
    const [rl,pf,du]=await Promise.all([db.collection('rules').get(),db.doc('settings/prefs').get(),db.doc('meta/dues').get()]);rules={};for(const d of rl.docs)rules[d.id]=d.data();if(pf.exists)prefs={...prefs,...pf.data()};if(du.exists)dues=du.data()||dues;
    // A failed read must stop the load: carrying on would save blank budgets or settings over the real ones.
    const b=await db.doc('budgets/default').get();if(b.exists){const x=b.data()||{};bud={cats:x.cats||{},months:x.months||{},roll:x.roll||null}}
    if(!bud.roll){const d=new Date(),p=new Date(d.getFullYear(),d.getMonth()-1,1);bud.roll={on:true,off:{},since:ymOf(p.getFullYear(),p.getMonth()+1)};saveBudgets()} // on by default, counting last month's leftovers
    await loadShared();await sendMissing().catch(console.error); // unsent ones are tried again on the next load
    const meta=await db.doc('meta/sync').get();
    const m=meta.exists?meta.data():{};
    applyPrefs();applyYear();
    status(allRows.length?syncedTxt(m.at):'Nothing yet. Connect your Gmail in More.');
    render();
    return m;
  }catch(err){clearTimeout(t);console.error(err);status("Couldn't load your data. Check your connection and reload.");return null}
}
async function saveRows(newRows){
  const byM={};for(const r of newRows)(byM[r.date.slice(0,7)]??=[]).push(r);
  for(const [m,list] of Object.entries(byM)){
    const merged = await mergeMonth(sb, 'months/'+m,list);
    allRows = allRows.filter(row=>row.hand||row.date.slice(0,7)!==m).concat(merged);
  }
}

/* ---------- sync: parse emails the Gmail script pushed into the inbox table ---------- */
function prog(p){$('prog').style.display=p==null?'none':'block';$('prog').firstElementChild.style.width=(p||0)*100+'%'}
let syncMeta={},again=false;
async function sync(background=false){
  if(!db||demo)return;
  if(busy){again=true;return} // run once more after this one, e.g. Gmail was connected mid-sync
  busy=true;$('sync').disabled=true;
  try{
    const known=new Set(allRows.map(r=>r.id));
    const reread=syncMeta.parser!==PARSER; // new patterns: read every saved email again
    let since=!reread&&syncMeta.inbox||'1970-01-01T00:00:00Z',newest=since;const found=[];let seen=0;
    if (!background) {status('Reading new alerts…');prog(.1)}
    for(let from=0;;from+=1000){
      const {data,error}=await sb.from('inbox').select('id,thread_id,sent_at,subject,body,received_at').gt('received_at',since).order('received_at').order('id').range(from,from+999);
      if(error)throw error;
      for(const m of data){
        seen++;if(m.received_at>newest)newest=m.received_at;
        if(known.has(m.id))continue;
        const o=parse((m.subject||'')+' '+(m.body||''));
        if(o){found.push(mk(o,{id:m.id,date:m.sent_at,threadId:m.thread_id},{id:m.thread_id}));known.add(m.id)}
      }
      if(!background)prog(.1+.6*Math.min(1,seen/3000));
      if(data.length<1000)break;
    }
    if (background && !seen && !(useGoogle() && gm.hasToken())) {
      status(useGoogle()?'Tap Sync to reconnect Gmail':syncedTxt(syncMeta.at));
      return;
    }
    let gAt=!reread&&syncMeta.gmailAt||null;
    if(useGoogle()&&gm.hasToken()){
      const since=gAt?new Date(gAt-3*864e5):new Date(new Date().getFullYear(),0,1);
      const started=Date.now();let total=0;
      const {msgs,partial}=await gm.fetchAlerts(since,known,(d,t)=>{if(t!=null)total=t;status(`Reading Gmail… ${d} of ${total}`);prog(.1+.7*d/Math.max(1,total))});
      for(const m of msgs){const o=parse((m.subject||'')+' '+(m.body||''));if(o&&!known.has(m.id)){found.push(mk(o,{id:m.id,date:m.sent_at,threadId:m.thread_id},{id:m.thread_id}));known.add(m.id)}}
      googleDues(msgs);
      if(!partial)gAt=started; // else retry the unread ones next time
    }
    if(found.length){status('Saving…');prog(.8);await saveRows(found)}
    if(found.length){applyYear();render()}
    const now=Date.now(), next={at:now,by:'page',inbox:newest,gmailAt:gAt,parser:PARSER};
    await db.doc('meta/sync').set(next);
    syncMeta=next;
    status(`${found.length?`${found.length} new · `:''}${syncedTxt(now)}`);

    if(!useGoogle())await syncDues(!background||seen>0);else if(dues._dirty){delete dues._dirty;await db.doc('meta/dues').set(dues);render()}
    gmailState();
    if(useGoogle()&&!gm.hasToken())status('Tap Sync to read new Gmail alerts');
  }catch(err){console.error(err);status(err.code==='expired'?err.message:"Couldn't finish syncing. Your saved data is safe. Tap Sync to try again.")}
  finally{busy=false;$('sync').disabled=false;prog(null);if(again){again=false;sync()}}
}
async function syncDues(force){
  if(!db||useGoogle()||(!force&&Date.now()-(dues.at||0)<12*3600e3))return;
  try{
    const after=new Date(Date.now()-75*864e5).toISOString();
    const {data,error}=await sb.from('inbox').select('id,thread_id,sent_at,subject,body').gt('sent_at',after).ilike('subject','%statement%').limit(200);
    if(error)return;
    const latest={};
    for(const r of data){const x=parseDue({id:r.id,subject:r.subject,snippet:String(r.body||'').slice(0,1500),date:r.sent_at,viewUrl:r.thread_id?'https://mail.google.com/mail/u/0/#all/'+encodeURIComponent(r.thread_id):''});if(x&&(!latest[x.k]||latest[x.k].stmt<x.stmt))latest[x.k]=x}
    dues={items:Object.values(latest).map(x=>({...x,total:isNaN(x.total)?null:x.total,min:isNaN(x.min)?null:x.min})),at:Date.now()};
    await db.doc('meta/dues').set(dues);render();
  }catch(e){}
}
function mk(o,m,th){
  const r={id:m.id,th:th.id||m.threadId,date:istDate(m.date),ts:new Date(m.date).getTime(),d:o.d,a:o.a,mer:o.mer,via:o.via||'',vpa:o.vpa||''};
  r.cat=categorise(o);return r;
}
const useGoogle=()=>gm.googleEnabled&&prefs.gmailVia==='google';
function googleDues(msgs){
  const latest={};for(const x of dues.items||[])latest[x.k]=x;let ch=false;
  for(const m of msgs){if(!/statement/i.test(m.subject||''))continue;const x=parseDue({id:m.id,subject:m.subject,snippet:String(m.body||'').slice(0,1500),date:m.sent_at,viewUrl:'https://mail.google.com/mail/u/0/#all/'+encodeURIComponent(m.thread_id||'')});
    if(x&&(!latest[x.k]||latest[x.k].stmt<x.stmt)){latest[x.k]={...x,total:isNaN(x.total)?null:x.total,min:isNaN(x.min)?null:x.min};ch=true}}
  if(ch)dues={items:Object.values(latest),at:Date.now(),_dirty:true};
}
function syncTap(){
  if(useGoogle()&&!gm.hasToken()){gm.connect(prefs.gmail).then(()=>sync()).catch(e=>status(e.message));return}
  sync();
}
$('sync').addEventListener('click',syncTap);

/* ---------- account, Gmail script, backup ---------- */
function saveFile(name,blob){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)}
let pTimer=null;
function savePrefs(){clearTimeout(pTimer);pTimer=setTimeout(async()=>{try{await db.doc('settings/prefs').set(prefs);$('psaved').textContent='Saved'}catch(err){$('psaved').textContent='Could not save: '+(err.code||err.message)}},500)}
// Salary: edit, preview the effect, then Save. Nothing changes until Save.
let salScope='month';
function salView(){
  const v=SAL, h=prefs.salaryHist||{}, ks=Object.keys(h).filter(k=>k!=='0000-01').sort(), last=ks[ks.length-1];
  $('salamt').textContent=salSet()?inr(v):'Not set';
  $('salnote').textContent=!salSet()?`Add salary to include it in income`:last?`since ${MN[+last.slice(5,7)-1]} ${last.slice(0,4)}`:'every month';
}
function salEdit(open){
  $('saled').hidden=!open;$('salview').hidden=open;
  if(!open)return;
  salScope=salSet()?'month':'year';
  $('psal').value=salSet()?SAL:'';
  salPreview();$('psal').focus();$('psal').select();
}
function salPreview(){
  const v=Math.round(+$('psal').value||0), now=new Date(), thisYr=now.getFullYear()===YEAR;
  $('salscope').innerHTML=`<span class="s mute">Starts from</span>${thisYr?`<button type="button" data-s="month" aria-pressed="${salScope==='month'}">${MN[now.getMonth()]} onward</button>`:''}<button type="button" data-s="year" aria-pressed="${salScope==='year'||!thisYr}">All of ${YEAR}</button>`;
  if(!thisYr)salScope='year';
  const ok=v>=1000&&v<=1e8;
  if(!ok){$('salprev').innerHTML=v?'<span class="loss">Enter a monthly amount between ₹1,000 and ₹10 crore.</span>':'Enter your monthly take-home salary.';$('salsave').disabled=true;return}
  const h=salPlan(v,salScope), mc=monthsCovered(), m0=sel||Math.min(curMonth(),mc)||1;
  const nOf=m=>salFrom(h,salBase(),ymOf(YEAR,m));
  const st=stats(rows.filter(r=>inMonth(r,m0)),salOf(m0)), d0=nOf(m0)-salOf(m0);
  let dy=0;for(let m=1;m<=mc;m++)dy+=nOf(m)-salOf(m);
  const yr=stats(rows,salSum(mc)), rate=(n,i)=>i?Math.round(n/i*100)+'%':'–';
  const arrow=(a,b)=>a===b?`<b>${a}</b> <span class="mute">no change</span>`:`${a} → <b>${b}</b>`;
  const pl=n=>(n<0?'−':'')+inr(Math.abs(n));
  $('salprev').innerHTML=`<b>What changes</b>
    <div class="sp"><span>${MN[m0-1]} saved</span><span>${arrow(pl(st.net),pl(st.net+d0))}</span></div>
    <div class="sp"><span>${MN[m0-1]} savings rate</span><span>${arrow(rate(st.net,st.income),rate(st.net+d0,st.income+d0))}</span></div>
    <div class="sp"><span>${YEAR} saved so far</span><span>${arrow(pl(yr.net),pl(yr.net+dy))}</span></div>`;
  $('salsave').disabled=!dy&&nOf(curMonth())===SAL&&salSet();
}
async function salSave(){
  const v=Math.round(+$('psal').value||0);if(!(v>=1000))return;
  prefs.salaryHist=salPlan(v,salScope);prefs.salary=v;
  applyPrefs();render();salEdit(false);
  toast('Salary saved. Every number is recalculated.');
  if(db)try{clearTimeout(pTimer);await db.doc('settings/prefs').set(prefs);$('psaved').textContent=''}catch(err){$('psaved').textContent='Could not save: '+(err.code||err.message)}
}
$('saledit').addEventListener('click',()=>salEdit(true));
$('salcancel').addEventListener('click',()=>salEdit(false));
$('salsave').addEventListener('click',salSave);
$('psal').addEventListener('input',salPreview);
$('psal').addEventListener('keydown',e=>{if(e.key==='Enter'&&!$('salsave').disabled)salSave();else if(e.key==='Escape')salEdit(false)});
$('salscope').addEventListener('click',e=>{const b=e.target.closest('button[data-s]');if(b){salScope=b.dataset.s;salPreview()}});

$('precv').addEventListener('change',e=>{prefs.countReceived=e.target.checked;render();savePrefs()});
$('pself').addEventListener('input',e=>{prefs.selfName=e.target.value.trim().slice(0,40);applyPrefs();render();savePrefs()});
async function gmailState(){
  if(useGoogle()){$('gstate').textContent=!prefs.gmail?'not connected yet.':gm.hasToken()?`${prefs.gmail}: connected with Google. Checks every five minutes while open. Tap Sync to check now.`:`${prefs.gmail}: Google access has expired. Tap Sync to sign in again and read new alerts.`;return}
  const {count}=await sb.from('inbox').select('id',{count:'exact',head:true});
  const {data}=await sb.from('inbox').select('received_at').order('received_at',{ascending:false}).limit(1);
  $('gstate').textContent=(prefs.gmail?prefs.gmail+': ':'')+(count?`connected. ${count} emails received, latest ${new Date(data[0].received_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}.`:'not connected yet.');
}
$('mkscript').addEventListener('click',async()=>{
  $('mkscript').disabled=true;
  try{
    const {data:tok,error}=await sb.rpc('new_ingest_token');if(error)throw error;
    $('script').textContent=appsScript({url:SUPABASE_URL,key:SUPABASE_KEY,token:tok,email:prefs.gmail||''});
    $('script').hidden=false;$('cpscript').hidden=false;$('mkscript').textContent='Make a new script';
  }catch(err){$('gstate').textContent='Could not make the script: '+(err.message||err.code)}
  finally{$('mkscript').disabled=false}
});
$('cpscript').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('script').textContent);$('cpscript').textContent='Copied'}catch{$('cpscript').textContent='Select the text and copy it'}});
$('backup').addEventListener('click',async()=>{
  $('bkst').textContent='Preparing…';
  try{
    const out=[];for(let from=0;;from+=1000){const {data,error}=await sb.from('docs').select('path,data,updated_at').order('path').range(from,from+999);if(error)throw error;out.push(...data);if(data.length<1000)break}
    saveFile(`expense-filer-backup-${new Date().toISOString().slice(0,10)}.json`,new Blob([JSON.stringify({exportedAt:new Date().toISOString(),docs:out},null,1)],{type:'application/json'}));
    $('bkst').textContent=`${out.length} documents saved`;
  }catch(err){$('bkst').textContent='Backup failed: '+(err.message||err.code)}
});

$('restore').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0];e.target.value='';if(!f||!db)return;
  $('bkst').textContent='Reading…';
  try{
    const j=JSON.parse(await f.text());const list=Array.isArray(j.docs)?j.docs:[];
    const ok=x=>x&&typeof x.path==='string'&&/^[A-Za-z0-9_-]+\/[^/]+$/.test(x.path)&&x.data&&typeof x.data==='object';
    let added=0,docsN=0;
    for(const x of list.filter(ok)){
      const ref=db.doc(x.path),cur=await ref.get();
      if(x.path.startsWith('months/')&&Array.isArray(x.data.rows)){
        const have=cur.exists&&Array.isArray(cur.data().rows)?cur.data().rows:[];
        const map=new Map(have.map(r=>[r.id,r]));let n=0;
        for(const r of x.data.rows)if(r&&r.id&&!map.has(r.id)&&typeof r.a==='number'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date||'')){map.set(r.id,r);n++}
        if(n){await mergeMonth(sb, x.path,[...map.values()]);added+=n;docsN++}
      }else if(x.path==='settings/prefs'&&cur.exists){
        const merged={...x.data,...cur.data()};for(const k of Object.keys(cur.data()))if((cur.data()[k]==null||cur.data()[k]==='')&&x.data[k]!=null)merged[k]=x.data[k];
        await ref.set(merged);docsN++;
      }else if(!cur.exists){await ref.set(x.data);docsN++}
      $('bkst').textContent=`Restoring… ${added} transactions added`;
    }
    $('bkst').textContent=`Done: ${added} transactions added, ${docsN} documents updated. Reloading…`;
    setTimeout(()=>location.reload(),1200);
  }catch(err){$('bkst').textContent='Could not restore that file: '+(err.message||err.code)}
});

/* ---------- sign in, sign out, account menu ---------- */
async function signIn(provider,btn){
  $('lerr').textContent='';
  const label=btn.querySelector('span'),was=label.textContent;
  btn.dataset.l=was;btn.setAttribute('aria-busy','true');label.textContent=`Opening ${provider==='github'?'GitHub':'Google'}…`;
  const {error}=await sb.auth.signInWithOAuth({provider,options:{redirectTo:location.origin+location.pathname}});
  if(error){btn.removeAttribute('aria-busy');label.textContent=was;$('lerr').textContent=`Could not start sign in: ${error.message}`}
}
$('gh').addEventListener('click',()=>signIn('github',$('gh')));
if(import.meta.env.VITE_AUTH_GOOGLE==='1'){$('gg').hidden=false;$('gg').addEventListener('click',()=>signIn('google',$('gg')))}
// coming back from a browser back-swipe after starting sign in: reset the buttons
addEventListener('pageshow',e=>{if(e.persisted)for(const b of [$('gh'),$('gg')])if(b.dataset.l){b.removeAttribute('aria-busy');b.querySelector('span').textContent=b.dataset.l}});
{ // an OAuth error comes back in the URL: show it on the login card and clean the address bar
  const q=new URLSearchParams(location.search),h=new URLSearchParams(location.hash.slice(1));
  const err=q.get('error_description')||h.get('error_description');
  if(err){$('lerr').textContent=`Sign in did not finish: ${err}. Please try again.`;history.replaceState(null,'',location.pathname)}
}
// sign out asks for a second tap instead of a blocking dialog
function armSignOut(btn){
  let t=null;
  btn.addEventListener('click',async()=>{
    if(!btn.classList.contains('sure')){btn.classList.add('sure');btn.textContent='Tap again to sign out';t=setTimeout(()=>{btn.classList.remove('sure');btn.textContent='Sign out'},3500);return}
    clearTimeout(t);btn.setAttribute('aria-busy','true');btn.textContent='Signing out…';
    const {error}=await sb.auth.signOut({scope:'local'});
    if(error){gm.forgetToken();location.hash='';location.reload()}
  });
}
armSignOut($('signout'));armSignOut($('msignout'));
const menuOpen=open=>{$('acctm').hidden=!open;$('mscrim').hidden=!open;$('acctb').setAttribute('aria-expanded',String(open));if(open)$('acctm').querySelector('button[aria-pressed=true]')?.focus()};
$('acctb').addEventListener('click',()=>menuOpen($('acctm').hidden));
$('mscrim').addEventListener('click',()=>menuOpen(false));
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('acctm').hidden){menuOpen(false);$('acctb').focus()}});
$('msettings').addEventListener('click',()=>{menuOpen(false);location.hash='more'});
function showUser(user){
  const md=user.user_metadata||{},prov=(user.app_metadata||{}).provider||'github';
  const name=md.user_name||md.preferred_username||md.full_name||md.name||user.email||'You';
  const via=`${prov==='google'?'Google':'GitHub'} account${user.email&&user.email!==name?' · '+user.email:''}`;
  const pic=md.avatar_url||md.picture;
  const av=pic&&/^https:\/\//.test(pic)?`<img src="${esc(pic)}" alt="" referrerpolicy="no-referrer">`:esc((name.trim()[0]||'?').toUpperCase());
  for(const id of ['acctb','mav','aav'])$(id).innerHTML=av;
  $('acctb').hidden=false;
  $('mname').textContent=$('who').textContent=name;
  $('mvia').textContent=$('whovia').textContent=via;
}

/* folded sections remember whether you left them open */
{
  let open=[];try{open=JSON.parse(localStorage.getItem('ef-fold')||'[]')}catch{}
  for(const d of document.querySelectorAll('details.fold,details.more-d')){
    if(open.includes(d.id))d.open=true;
    d.addEventListener('toggle',()=>{const s=new Set(open);d.open?s.add(d.id):s.delete(d.id);open=[...s];try{localStorage.setItem('ef-fold',JSON.stringify(open))}catch{}});
  }
}



/* ---------- onboarding: Gmail address, then the script, then wait for first emails ---------- */
let onbTimer=null;
function onbStep(n){
  for(const sec of document.querySelectorAll('#onb section'))sec.hidden=sec.dataset.s!==String(n);
  $('onbn').textContent=n==='g'?'Last step':`Step ${n} of 3`;$('oskip').hidden=n===3&&!$('odone').hidden;
  clearInterval(onbTimer);if(n===3)onbWait();
}
function openOnb(){
  $('oemail').value=prefs.gmail||'';$('osal').value=+prefs.salary>0?prefs.salary:'';$('oself').value=prefs.selfName||'';
  $('onb').hidden=false;if(gm.googleEnabled){onbStep('g')}else{onbStep(1);setTimeout(()=>$('oemail').focus(),50)}
}
function closeOnb(){clearInterval(onbTimer);$('onb').hidden=true}
$('onbf1').addEventListener('submit',async e=>{
  e.preventDefault();
  const email=$('oemail').value.trim().toLowerCase();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return;
  prefs.gmail=email;prefs.gmailVia='script';gm.forgetToken();const sal=Math.round(+$('osal').value||0);if(sal>0&&sal!==SAL){if(Object.keys(prefs.salaryHist||{}).length)prefs.salaryHist=salPlan(sal,'month');prefs.salary=sal}
  const sn=$('oself').value.trim();if(sn)prefs.selfName=sn.slice(0,40);
  applyPrefs();render();
  const btn=e.submitter;if(btn)btn.disabled=true;
  try{
    await db.doc('settings/prefs').set(prefs);
    const {data:tok,error}=await sb.rpc('new_ingest_token');if(error)throw error;
    $('oscript').textContent=appsScript({url:SUPABASE_URL,key:SUPABASE_KEY,token:tok,email});
    $('script').textContent=$('oscript').textContent;
    $('oemail2').textContent=email;
    $('oopen').href='https://script.google.com/home/projects/create?authuser='+encodeURIComponent(email);
    $('ocopy').textContent='Copy my script';
    onbStep(2);
  }catch(err){$('oerr').textContent='Could not save: '+(err.message||err.code)}
  finally{if(btn)btn.disabled=false}
});
$('ocopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('oscript').textContent);$('ocopy').textContent='Copied ✓'}catch{$('ocopy').textContent='Open "Show the script" and copy it'}});
$('onext2').addEventListener('click',()=>onbStep(3));
$('oback').addEventListener('click',()=>onbStep(1));
$('oskip').addEventListener('click',()=>{closeOnb();if(!prefs.gmail){prefs.onbSkipped=true;db.doc('settings/prefs').set(prefs).catch(()=>{})}});
$('gscript').addEventListener('click',()=>{onbStep(1);setTimeout(()=>$('oemail').focus(),50)});
$('gconn').addEventListener('click',()=>{
  $('gerr').textContent='';
  gm.connect(prefs.gmail).then(async()=>{
    const email=(await gm.profileEmail()).toLowerCase();
    prefs.gmail=email;prefs.gmailVia='google';delete prefs.onbSkipped;
    await db.doc('settings/prefs').set(prefs);
    closeOnb();location.hash='#home';await sync();
  }).catch(e=>{$('gerr').textContent=e.message});
});
$('odone').addEventListener('click',()=>{closeOnb();location.hash='#home'});
async function inboxCount(){const {count}=await sb.from('inbox').select('id',{count:'exact',head:true});return count||0}
function onbWait(){
  $('odone').hidden=true;$('o3h').textContent='Waiting for your first emails…';$('o3bar').style.width='8%';
  const t0=Date.now();let last=-1,stable=0;
  const tick=async()=>{
    let n=0;try{n=await inboxCount()}catch{}
    const mins=(Date.now()-t0)/60e3;
    $('o3bar').style.width=Math.min(90,8+mins*30)+'%';
    if(n>0){
      $('o3h').textContent=`Received ${n} emails…`;
      stable=n===last?stable+1:0;last=n;
      if(stable>=2){clearInterval(onbTimer);$('o3p').textContent='Building your dashboard…';await sync();$('o3bar').style.width='100%';
        $('o3h').textContent=`All set: ${allRows.length} transactions`;$('o3p').textContent='New alerts arrive every 30 minutes. Pull to refresh or press Sync any time.';$('odone').hidden=false;$('oskip').hidden=true}
    }else if(mins>3){$('o3p').innerHTML='Nothing yet. In Apps Script, check that you chose <b>setup</b> and pressed Run, and that it finished without a red error. If it says the script is for another account, open it signed in to the right Gmail.'}
  };
  tick();onbTimer=setInterval(tick,6000);
}
$('reonb').addEventListener('click',openOnb);

/* ---------- boot ---------- */
initTheme();
try{const m=localStorage.getItem('ef-m');if(m!==null&&!isNaN(+m))sel=+m;const y=localStorage.getItem('ef-y');if(y&&!isNaN(+y))YEAR=+y}catch{}
route();render();
let started=false, stopWatching;
async function start(user){
  if(started)return;started=true;
  $('login').hidden=true;
  showUser(user);me=user.id;
  $('invname').value=$('joinname').value=(user.user_metadata?.full_name||user.user_metadata?.name||user.user_metadata?.user_name||'').split(' ')[0].slice(0,30);
  db=makeDb(user.id);
  $('sync').disabled=true;
  const loaded=await loadDb();
  if(!loaded){db=null;return} // nothing loaded, so nothing may be saved
  $('sync').disabled=false;
  syncMeta=loaded;
  stopWatching=watchAlerts(sb,user.id,{
    ready:()=>$('onb').hidden && !!prefs.gmail,
    google:useGoogle,
    refresh:()=>sync(true),
    offline:()=>status('Offline · showing saved data')
  });
  if(+prefs.salary>0===false&&allRows.length)status('Set your monthly salary in More › Account.');
  gmailState().catch(()=>{});
  if(invite){$('join').showModal();if(!prefs.gmail)return}
  if(!prefs.gmail&&!prefs.onbSkipped){openOnb();return}
  if(!syncMeta.at||syncMeta.parser!==PARSER||Date.now()-syncMeta.at>15*60e3)await sync();
  else syncDues();
}
if(demo){
  db=sampleDb();
  showUser({user_metadata:{name:'Demo account'}});
  for(const id of ['sync','signout','msignout','gmail','f-backup'])$(id).hidden=true;
  $('mvia').textContent=$('whovia').textContent='Sample data · changes reset on reload';
  loadDb().then(()=>status('Demo · sample data'));
}else{
sb.auth.onAuthStateChange((ev,session)=>{
  if(ev==='SIGNED_OUT'){stopWatching?.();gm.forgetToken();location.hash='';location.reload();return}
  if(session&&session.user)setTimeout(()=>start(session.user),0);
});
sb.auth.getSession().then(({data})=>{if(data.session)start(data.session.user);else{$('login').hidden=false;status('Signed out')}});

}
