// Reads bank alerts straight from Gmail in the browser with a short-lived Google token
// (Google Identity Services, gmail.readonly). Nothing is stored server side except the parsed rows.
import { ALERTS } from './script.js';

const CID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
export const googleEnabled = !!CID;
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
let token = null, exp = 0;
try { const t = JSON.parse(sessionStorage.getItem('ef-gt') || 'null'); if (t && t.exp > Date.now() + 60e3) { token = t.token; exp = t.exp; } } catch {}

// Load the Google script early: requestAccessToken must run inside the tap, without awaiting anything first.
let gsiReady = false, gsiFailed = false;
if (googleEnabled) {
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = () => { gsiReady = true; }; s.onerror = () => { gsiFailed = true; };
  document.head.appendChild(s);
}

export const hasToken = () => !!token && Date.now() < exp - 60e3;
export const forgetToken = () => { token = null; exp = 0; try { sessionStorage.removeItem('ef-gt'); } catch {} };

// Call directly from a click handler.
export function connect(hint) {
  return new Promise((resolve, reject) => {
    if (gsiFailed) { reject(new Error('Google sign-in could not load (an ad blocker or the network may be blocking accounts.google.com). Allow it, or set up Gmail with the Apps Script instead.')); return; }
    if (!gsiReady || !window.google?.accounts?.oauth2) { reject(new Error('Google sign-in is still loading. Try again in a moment.')); return; }
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CID, scope: SCOPE, login_hint: hint || undefined,
      callback: (r) => {
        if (r.error || !r.access_token) { reject(new Error(r.error_description || r.error || 'Google did not give access')); return; }
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) { reject(new Error('Gmail read access was not allowed. Tick the Gmail box when Google asks.')); return; }
        token = r.access_token; exp = Date.now() + (+r.expires_in || 3600) * 1000;
        try { sessionStorage.setItem('ef-gt', JSON.stringify({ token, exp })); } catch {}
        resolve(token);
      },
      error_callback: (e) => reject(new Error(e && e.type === 'popup_closed' ? 'The Google window was closed' : (e && e.message) || 'Google sign-in failed')),
    });
    client.requestAccessToken({ prompt: hint ? '' : 'consent' });
  });
}

async function api(path) {
  let r;
  // Retry rate limits and server errors: 1s, 2s, 4s.
  for (let i = 0; ; i++) {
    r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + token } });
    if ((r.status !== 429 && r.status < 500) || i === 3) break;
    await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i));
  }
  if (r.status === 401) { forgetToken(); const e = new Error('Google access expired. Press Sync to reconnect.'); e.code = 'expired'; throw e; }
  if (!r.ok) throw new Error('Gmail error ' + r.status);
  return r.json();
}
export async function profileEmail() { return (await api('/profile')).emailAddress; }

const fmt = (d) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
const b64 = (s) => { try { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); } catch { return ''; } };
function bodyOf(p) {
  let plain = '', html = '';
  (function walk(x) { if (!x) return; if (x.mimeType === 'text/plain' && x.body?.data) plain += b64(x.body.data); else if (x.mimeType === 'text/html' && x.body?.data) html += b64(x.body.data); (x.parts || []).forEach(walk); })(p);
  if (plain) return plain;
  // Tags become spaces so table cells don't run together; DOMParser then decodes every entity (&#8377; → ₹).
  const text = html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  return new DOMParser().parseFromString(text, 'text/html').documentElement.textContent.replace(/\u00a0/g, ' ');
}
const header = (m, n) => ((m.payload?.headers || []).find((h) => h.name.toLowerCase() === n) || {}).value || '';

// Messages after `since` that are not in `known`, shaped like inbox rows.
// partial = some messages could not be read, so the caller must not move its checkpoint past them.
export async function fetchAlerts(since, known, onProgress) {
  const q = ALERTS + ' after:' + fmt(since);
  const ids = []; let page = '';
  do {
    const r = await api('/messages?maxResults=500&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + page : ''));
    for (const m of r.messages || []) if (!known.has(m.id)) ids.push(m);
    page = r.nextPageToken || '';
  } while (page); // no cap: skipping older ids would lose them for good once the checkpoint moves
  const out = []; let done = 0, partial = false;
  const work = async () => {
    while (ids.length) {
      const { id } = ids.shift();
      let m;
      try { m = await api('/messages/' + id + '?format=full'); }
      catch (e) { partial = true; if (e.code === 'expired') ids.length = 0; onProgress && onProgress(++done); continue; }
      out.push({ id: m.id, thread_id: m.threadId, sent_at: new Date(+m.internalDate).toISOString(), subject: header(m, 'subject'), body: bodyOf(m.payload).slice(0, 6000) });
      onProgress && onProgress(++done);
    }
  };
  const total = ids.length; onProgress && onProgress(0, total);
  await Promise.all([work(), work(), work(), work()]);
  return { msgs: out, partial };
}
