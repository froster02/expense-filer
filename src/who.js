// Who an expense was for. Stored as `who` in marks/<msgId>, next to the category and filed marks.
// `mine` is my part in rupees of an expense that was for both, and is only stored when it isn't half.
export const WHO = ['Me','Both','Her'];

// The usual label for anything not labelled by hand (settings/prefs `whoDefault`).
export const usualWho = prefs => WHO.includes(prefs?.whoDefault) ? prefs.whoDefault : 'Both';
// Money sent to a person isn't a shared purchase, so it stays mine until labelled.
export const usualFor = (cat,prefs) => cat==='Sent to people' ? 'Me' : usualWho(prefs);
export const whoOf = (mark,usual='Both') => WHO.includes(mark?.who) ? mark.who : usual;

const half = a => Math.round(Math.round(a*100)/2)/100;

// My part of one payment, to the paisa.
export function myPart(r, mark, usual) {
  const who = whoOf(mark,usual);
  if (who==='Me') return r.a;
  if (who==='Her') return 0;
  return mark?.mine>0 && mark.mine<r.a ? mark.mine : half(r.a);
}

// The mark to save when I type my part of a payment of `a`. All or nothing becomes Me or Her.
export function splitMark(mark, a, mine) {
  const {mine:_, ...rest} = mark ?? {};
  if (mine>=a) return {...rest, who:'Me'};
  if (mine<=0) return {...rest, who:'Her'};
  return mine===half(a) ? {...rest, who:'Both'} : {...rest, who:'Both', mine};
}

// What was paid under each label, and how all of it divides into mine and hers.
// `usualOf` gives the usual label for a row.
export function whoTotals(list, marks, usualOf=()=>'Both') {
  const paise = {Me:0,Both:0,Her:0};
  let paid = 0, mine = 0;
  for (const r of list) {
    const a = Math.round(r.a*100);
    const usual = usualOf(r);
    paid += a;
    paise[whoOf(marks[r.id],usual)] += a;
    mine += Math.round(myPart(r,marks[r.id],usual)*100);
  }
  return {Me:paise.Me/100, Both:paise.Both/100, Her:paise.Her/100, paid:paid/100, mine:mine/100, hers:(paid-mine)/100};
}
