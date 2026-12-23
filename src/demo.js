// Temporary, in-memory data for running the frontend without a backend.
export function sampleDb() {
  const docs = new Map();
  const merchants = [
    ['Swiggy','Food delivery',385], ['Uber','Travel',242],
    ['Blinkit','Groceries',862], ['Amazon','Shopping',1450],
    ['Blue Tokai','Eating out',315], ['Zomato','Food delivery',560],
    ['BigBasket','Groceries',1260], ['Myntra','Shopping',2149],
  ];
  const today = new Date();
  for (let offset=0; offset<6; offset++) {
    const start = new Date(today.getFullYear(), today.getMonth()-offset, 1);
    const key = start.getFullYear()+'-'+String(start.getMonth()+1).padStart(2,'0');
    const days = offset ? new Date(today.getFullYear(), today.getMonth()-offset+1, 0).getDate() : today.getDate();
    const rows = Array.from({length:32}, (_,i)=>{
      const [mer,cat,price] = merchants[i%merchants.length];
      const day = days-Math.floor(i*days/32);
      const date = key+'-'+String(day).padStart(2,'0');
      return {id:key+'-'+i, date, ts:Date.parse(date)-i, mer, cat, d:'D',
        a:price+(i*47+offset*31)%240, via:i%3?'UPI':'HDFC • 4821'};
    });
    docs.set('months/'+key,{rows});
  }
  docs.set('settings/prefs',{salary:85000});
  docs.set('budgets/default',{cats:{Shopping:14000,Groceries:11000,Travel:5000,'Food delivery':6500,'Eating out':3500},roll:{on:false,off:{}}});
  const doc = path => ({
    id:path.split('/')[1], exists:docs.has(path), data:()=>docs.get(path),
    get:async()=>doc(path), set:async value=>docs.set(path,value), delete:async()=>docs.delete(path)
  });
  return {doc,collection:name=>({get:async()=>({docs:[...docs.keys()].filter(k=>k.startsWith(name+'/')).map(doc)})})};
}
