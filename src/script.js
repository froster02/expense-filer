// Builds the Google Apps Script each person pastes into script.google.com.
// It runs inside their own Google account, reads only bank and card emails,
// and sends them to the `ingest` function with their personal token.
export const ALERTS = 'from:(alerts@hdfcbank.bank.in OR alerts@hdfcbank.net OR nachautoemailer@hdfcbank.net OR alerts@axis.bank.in OR alerts@axisbank.com OR credit_cards@icici.bank.in OR credit_cards@icicibank.com OR customercare@icicibank.com OR hsbc@hsbc.bank.in OR hsbc@mail.hsbc.co.in OR alerts@mail.hsbc.co.in OR noreply-cardinfo@services.pluxee.in OR cc.statements@axis.bank.in OR cc.statements@axisbank.com OR creditcardstatement@mail.hsbc.bank.in OR creditcardstatement@mail.hsbc.co.in)';

export function appsScript({ url, key, token, email }) {
  return `// Expense filer: sends your bank and card alert emails to your Expense filer account.
// Keep this private: the TOKEN below lets anyone add emails to your account.
const SUPABASE_URL = ${JSON.stringify(url)};
const SUPABASE_KEY = ${JSON.stringify(key)};
const TOKEN = ${JSON.stringify(token)};
const QUERY = ${JSON.stringify(ALERTS)};
const GMAIL = ${JSON.stringify(email || '')};

// Run this once by hand. It schedules push() every 30 minutes and does a first run.
function setup() {
  const me = Session.getActiveUser().getEmail();
  if (GMAIL && me && me.toLowerCase() !== GMAIL.toLowerCase()) {
    throw new Error('This script is meant for ' + GMAIL + ' but is running as ' + me + '. Open script.google.com signed in to ' + GMAIL + ' and paste it there.');
  }
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('push').timeBased().everyMinutes(30).create();
  PropertiesService.getScriptProperties().deleteAllProperties();
  push();
}

function push() {
  const props = PropertiesService.getScriptProperties();
  const last = Number(props.getProperty('last')) || 0;
  let index = Number(props.getProperty('cursor')) || 0;
  const startDate = last ? new Date(last - 3 * 864e5) : new Date(new Date().getFullYear(), 0, 1);
  const query = QUERY + ' after:' + Utilities.formatDate(startDate, 'Asia/Kolkata', 'yyyy/MM/dd');
  const runStart = Date.now();
  let batch = [];
  while (true) {
    const threads = GmailApp.search(query, index, 100);
    if (!threads.length) break;
    threads.forEach(function (th) {
      th.getMessages().forEach(function (m) {
        batch.push({ id: m.getId(), threadId: th.getId(), date: m.getDate().toISOString(), from: m.getFrom(),
                     subject: m.getSubject(), body: m.getPlainBody().slice(0, 6000) });
        if (batch.length >= 200) { send(batch); batch = []; }
      });
    });
    index += threads.length;
    if (Date.now() - runStart > 4.5 * 60e3) { // Apps Script stops at 6 minutes: carry on next run
      send(batch);
      props.setProperty('cursor', String(index));
      return;
    }
  }
  send(batch);
  props.deleteProperty('cursor');
  props.setProperty('last', String(runStart));
}

function send(batch) {
  if (!batch.length) return;
  const res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/ingest', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: SUPABASE_KEY },
    payload: JSON.stringify({ p_token: TOKEN, p_msgs: batch })
  });
  if (res.getResponseCode() >= 300) throw new Error('Expense filer refused the emails: ' + res.getContentText());
}
`;
}
