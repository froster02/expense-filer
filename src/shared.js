// Money between the two of us: expenses typed in by hand (docs hand/<id>), and who owes whom.
// A row with by:'Her' is something she paid for, so it never left my account.
import { myPart } from './who.js';

export const SETTLE = 'Settle up';
export const fromHer = r => r.d==='C' || r.by==='Her';

const DAY = 864e5;

// Cash I log was already counted when I withdrew it, so it is taken off the latest withdrawals before it.
// Changes `a` on the withdrawal rows and keeps the withdrawn amount in `full`; safe to run again.
// shortcut: only withdrawals from the last 31 days, so an entry today never rewrites an old month.
export function useCash(rows, isWithdrawal) {
  for (const r of rows) if (r.full!=null) { r.a = r.full; delete r.full; }
  const taken = rows.filter(isWithdrawal).sort((a,b)=>b.ts-a.ts);
  const spent = rows.filter(r=>r.hand && !fromHer(r)).sort((a,b)=>a.ts-b.ts);
  for (const s of spent) {
    let left = Math.round(s.a*100);
    for (const w of taken) {
      if (!left) break;
      if (w.date>s.date || Date.parse(s.date)-Date.parse(w.date)>31*DAY) continue;
      const have = Math.round(w.a*100), use = Math.min(left,have);
      if (!use) continue;
      w.full ??= w.a;
      w.a = (have-use)/100;
      left -= use;
    }
  }
}

// What one expense or Settle up row does to the balance, in rupees: above zero she owes me more, below zero I owe her more.
export function effect(r, mark, usual, cat) {
  if (cat===SETTLE) return fromHer(r) ? -r.a : r.a;
  const a = Math.round(r.a*100), mine = Math.round(myPart(r,mark,usual)*100);
  return (fromHer(r) ? -mine : a-mine)/100;
}
export const total = effects => effects.reduce((sum,e)=>sum+Math.round(e*100),0)/100;
