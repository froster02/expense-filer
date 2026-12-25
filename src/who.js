// Who an expense was for. Stored as `who` in marks/<msgId>, next to the category and filed marks.
export const WHO = ['Me','Her','Both'];

// Anything without a valid label counts as Me.
export const whoOf = mark => WHO.includes(mark?.who) ? mark.who : 'Me';

// Totals per label. Both keeps its own total and is never divided.
export function whoTotals(list, marks) {
  const totals = {Me:0,Her:0,Both:0};
  for (const r of list) totals[whoOf(marks[r.id])] += Math.round(r.a*100);
  for (const k of WHO) totals[k] /= 100;
  return totals;
}
