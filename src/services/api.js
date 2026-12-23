// Talks to the server. Every request carries the session cookie; changes also
// carry the CSRF token the server issued for this session.
//
// On GitHub Pages (built with VITE_STATIC=1) there is no server: the page reads
// encrypted data published by GitHub Actions and is view-only.
import { decrypt, deriveKey, forgetKey, inboxTopic, openMessage, sealMessage } from './vault';
import { awaiting, withAnswers } from './chatView';
import { parseSlipText } from './copySlip';
import { INBOX_SERVERS } from './inboxServers';

/** Post an encrypted message to the first inbox server that takes it (ntfy.sh alone refuses web pages since Dec 2026). */
async function postInbox(topic, sealed) {
  let last = null;
  const send = server => fetch(server + '/' + topic, { method: 'POST', body: sealed });
  for (const server of INBOX_SERVERS) {
    try {
      let response = await send(server);
      // "Too many requests" passes after a few seconds: one more try.
      if (response.status === 429) { await new Promise(resolve => setTimeout(resolve, 5000)); response = await send(server); }
      if (response.ok) return response;
      last = response;
    } catch { /* try the next server */ }
  }
  if (last) return last;
  throw new Error('Could not reach the inbox. Check the connection and try again.');
}

export const STATIC = import.meta.env.VITE_STATIC === '1';
export const READ_ONLY = 'This online page is view-only. Place manual bets, pause AIs or start seasons in the local app.';
export const SERVER_DOWN = 'The Quiet Quorum server is not running. Start it with “Start Quiet Quorum.bat” (keep its window open), then reload this page.';

let csrf = '';

/* ------------------------------------------------- GitHub Pages mode --- */

let staticData = null, staticKey = null, loadedAt = 0;
// Built with VITE_DATA_URL pointing at the "data" branch, which the engine updates every 15 minutes.
export const DATA_FILE = import.meta.env.VITE_DATA_URL || './data.enc.json';

// The AI council, published apart and encrypted with its own code (COUNCIL_CODE).
const COUNCIL_FILE = DATA_FILE.replace(/data.enc.json$/, 'council.enc.json');

/**
 * The council's meetings and tickets. Online the council key comes inside the dashboard data (see openCouncilFromDashboard),
 * so no second code; the code form is only a fallback for data published before that. The local app is already behind a login.
 */
let councilBoxCache = null;
/** The encrypted council file (fetched once per page visit). */
export async function councilBox(fresh = false) {
  if (councilBoxCache && !fresh) return councilBoxCache;
  const response = await fetch(COUNCIL_FILE + '?t=' + Date.now(), { cache: 'no-store' });
  if (!response.ok) throw new Error('Nothing published yet. The council appears after the COUNCIL_CODE secret is added and the engine restarts.');
  return (councilBoxCache = await response.json());
}

export async function loadCouncil(code) {
  if (!STATIC) return request('/api/council');
  const box = await councilBox();
  let key;
  try { key = await deriveKey(code, box); } catch { throw new Error('Wrong code.'); }
  return openCouncilWithKey(key);
}

/** Opens the council with a key already derived (from this tab's memory or the fingerprint unlock). */
export async function openCouncilWithKey(key) {
  const box = await councilBox();
  try { const data = await decrypt(key, box); councilKey = key; return data; }
  catch { throw new Error('Wrong code.'); }
}

/**
 * Online: opens the council with the key the engine puts inside the (already unlocked) dashboard data.
 * null when this data carries no key yet (published by an older engine, or no COUNCIL_CODE): then the code form shows.
 */
export async function openCouncilFromDashboard() {
  await reloadStatic();
  const raw = staticData?.councilKey;
  if (!raw) return null;
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(raw), c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']);
  try { return await openCouncilWithKey(key); }
  catch (err) { if (/Wrong code/.test(err.message)) return null; throw err; }
}

/** The key the council was opened with (to save it for the fingerprint unlock). */
export const currentCouncilKey = () => councilKey;

// The council's weekly films (film/make.mjs), on their own branch, encrypted with the council key.
let councilKey = null;
const FILM_BASE = DATA_FILE.replace(/\/data\/data\.enc\.json$/, '/council-film/');

/** The films made so far, newest first ([] when none, or in the local app). */
export async function listCouncilFilms() {
  if (!STATIC || !councilKey || FILM_BASE === DATA_FILE) return [];
  const response = await fetch(FILM_BASE + 'films.json?t=' + Date.now(), { cache: 'no-store' });
  return response.ok ? (await response.json()).films || [] : [];
}

const MY_FILMS_BASE = DATA_FILE.replace(/\/data\/data\.enc\.json$/, '/my-films/');

/** Downloads and decrypts one of the owner's films (its key comes inside the encrypted dashboard data). Online only. */
export async function openMyFilm(film) {
  if (MY_FILMS_BASE === DATA_FILE) throw new Error('Films play in the online dashboard.');
  const response = await fetch(MY_FILMS_BASE + film.file, { cache: 'force-cache' });
  if (!response.ok) throw new Error('This film could not be downloaded.');
  const sealed = new Uint8Array(await response.arrayBuffer());
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(film.key), c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, key, sealed.subarray(12));
  return URL.createObjectURL(new Blob([plain], { type: 'video/mp4' }));
}

/** Downloads and decrypts one film; returns a blob URL for a <video>. */
export async function openCouncilFilm(film) {
  const response = await fetch(FILM_BASE + film.file, { cache: 'force-cache' });
  if (!response.ok) throw new Error('This film could not be downloaded.');
  const sealed = new Uint8Array(await response.arrayBuffer());
  try {
    const old = staticData?.oldCouncilKeys?.[film.salt];   // made before the council key changed
    const key = old ? await crypto.subtle.importKey('raw', Uint8Array.from(atob(old), c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']) : councilKey;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, key, sealed.subarray(12));
    return URL.createObjectURL(new Blob([plain], { type: 'video/mp4' }));
  } catch { throw new Error('This film was made with an older code and cannot be opened.'); }
}

export async function fetchBox() {
  const response = await fetch(DATA_FILE + '?t=' + Date.now(), { cache: 'no-store' });
  if (!response.ok) throw new Error('No data published yet. The first GitHub Actions run creates it.');
  return response.json();
}

export function openStatic(payload, key) {
  staticData = payload; staticKey = key; loadedAt = Date.now();
}

async function reloadStatic(force = false) {
  if (!force && Date.now() - loadedAt < 60000) return;
  loadedAt = Date.now();
  try { staticData = await decrypt(staticKey, await fetchBox()); } catch { /* keep showing the last good data */ }
}

// Chat answers reach the page through the message servers, encrypted: the published data can be 5 minutes older than what the engine saved.
// Read from ntfy.sh (it lets pages read), so the other server stays free for what the page sends; that one only when ntfy.sh fails.
const ANSWER_SERVERS = [...INBOX_SERVERS].sort((a, b) => b.endsWith('ntfy.sh') - a.endsWith('ntfy.sh'));
let answers = [], answersAt = 0, answersSince = '3h';
async function loadAnswers() {
  if (Date.now() - answersAt < 8000) return;
  answersAt = Date.now();
  const topic = await inboxTopic(staticKey, 'chat-answers'), seen = [];
  for (const server of ANSWER_SERVERS) {
    try {
      const response = await fetch(server + '/' + topic + '/json?poll=1&since=' + answersSince, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) continue;
      for (const line of (await response.text()).split('\n').filter(Boolean)) {
        try { const event = JSON.parse(line); if (event.event === 'message') { answers.push(await openMessage(staticKey, event.message)); seen.push(event.time); } } catch { /* not ours */ }
      }
      break;
    } catch { /* the next server, or the published data brings them later */ }
  }
  if (seen.length) answersSince = Math.max(...seen);
  answers = [...new Map(answers.map(a => [a.messages?.map(m => m.id).join(), a])).values()].slice(-60);
}

function lock() {
  answers = []; answersAt = 0; answersSince = '3h';
  forgetKey();
  window.location.reload();
}

async function staticGet(path) {
  if (path === '/api/me') return { user: 'owner', csrf: '' };
  await reloadStatic();
  if (path === '/api/state') {
    if (!answersAt || awaiting(withAnswers(staticData.state.social, answers))) await loadAnswers();
    return { ...staticData.state, social: withAnswers(staticData.state.social, answers) };
  }
  if (path === '/api/matches') return { matches: staticData.matches, updatedAt: staticData.generatedAt, insights: staticData.insights || {} };
  throw new Error('Not available online');
}

// ntfy keeps messages up to 4096 characters; longer ones would become attachments.
const INBOX_LIMIT = 4000;

async function staticPost(path, body = {}) {
  if (path === '/api/logout') return lock();
  // Copying a ticket online: read it here against the published fixtures, then
  // send it encrypted to the engine's inbox; the next engine pass saves it.
  if (path === '/api/tickets/copy/preview') {
    await reloadStatic();
    return { ...parseSlipText(String(body.text || ''), staticData.matches || []), online: true };
  }
  if (path === '/api/tickets/copy') {
    // The inbox address comes from the key itself, so it works before the engine has published anything.
    const inbox = staticData.inbox || await inboxTopic(staticKey);
    const request = { id: crypto.randomUUID(), at: Date.now(), text: String(body.text || ''), stake: body.stake, bookmaker: body.bookmaker,
      skipProblems: Boolean(body.skipProblems), payout: body.payout };
    const sealed = await sealMessage(staticKey, request);
    if (sealed.length > INBOX_LIMIT) throw new Error('This ticket is too long to send online. Copy fewer lines (the matches and the amounts are enough).');
    const response = await postInbox(inbox, sealed);
    if (!response.ok) throw new Error('The inbox refused the ticket (HTTP ' + response.status + '). Try again in a minute.');
    return { queued: true, id: request.id };
  }
  // Weekly game picks travel the same encrypted way; a pick counts as of the moment it is sent.
  if (path === '/api/game') {
    const inbox = staticData.inbox || await inboxTopic(staticKey);
    const sealed = await sealMessage(staticKey, { id: crypto.randomUUID(), kind: 'game', at: Date.now(), week: body.week, picks: body.picks });
    const response = await postInbox(inbox, sealed);
    if (!response.ok) throw new Error('The inbox refused the picks (HTTP ' + response.status + '). Try again in a minute.');
    return { queued: true };
  }
  // Chat messages, votes and reactions on the fun page (body: { id, action }).
  if (path === '/api/chat') {
    const inbox = staticData.inbox || await inboxTopic(staticKey);
    const sealed = await sealMessage(staticKey, { id: body.id || crypto.randomUUID(), kind: 'chat', at: Date.now(), action: body.action });
    const response = await postInbox(inbox, sealed);
    if (!response.ok) throw new Error('The inbox refused the message (HTTP ' + response.status + '). Try again in a minute.');
    return { queued: true };
  }
  if (path === '/api/matches/refresh') { await reloadStatic(true); return { ok: true }; }
  throw new Error(READ_ONLY);
}

/* ------------------------------------------------------- server mode --- */

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options });
  } catch {
    throw new Error(SERVER_DOWN);
  }
  // The Vite dev proxy answers 502/504 when the server is not running.
  if (response.status === 502 || response.status === 504) throw new Error(SERVER_DOWN);
  if (response.status === 401) {
    window.location.assign('/login');
    throw new Error('Signed out');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed (' + response.status + ')');
  return data;
}

export async function me() {
  if (STATIC) return staticGet('/api/me');
  const data = await request('/api/me');
  csrf = data.csrf;
  return data;
}

export const get = path => STATIC ? staticGet(path) : request(path);

export async function post(path, body = {}) {
  if (STATIC) return staticPost(path, body);
  if (!csrf) await me();
  return request(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(body) });
}

export async function logout() {
  if (STATIC) return lock();
  try { await post('/api/logout'); } finally { window.location.assign('/login'); }
}
