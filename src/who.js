// Who an expense was for. Stored as `who` in marks/<msgId>, next to the category and filed marks.
// `share` is my percentage of an expense that was for both, and is only stored when it isn't half.
export const WHO = ['Me','Both','Her'];
export const HALF = 50;

// The usual label for anything not labelled by hand (settings/prefs `whoDefault`).
export const usualWho = prefs => WHO.includes(prefs?.whoDefault) ? prefs.whoDefault : 'Both';
// Money sent to a person isn't a shared purchase, so it stays mine until labelled.
export const usualFor = (cat,prefs) => cat==='Sent to people' ? 'Me' : usualWho(prefs);
export const whoOf = (mark,usual='Both') => WHO.includes(mark?.who) ? mark.who : usual;

export function shareOf(mark, usual) {
  const who = whoOf(mark,usual);
  if (who==='Me') return 100;
  if (who==='Her') return 0;
  const share = Math.round(Number(mark?.share));
  return share>=1 && share<=99 ? share : HALF;
}

// My part of one payment, to the paisa.
export const myPart = (r,mark,usual) => Math.round(Math.round(r.a*100)*shareOf(mark,usual)/100)/100;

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
