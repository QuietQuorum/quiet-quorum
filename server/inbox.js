// Tickets copied on the online (GitHub Pages) dashboard. The page has no server,
// so it encrypts the pasted ticket with the dashboard key and posts it to a
// private ntfy topic; each engine pass reads that topic and saves the tickets.
//
// - The topic name is derived from the key, so only someone with the dashboard
//   password knows it (it is published only inside the encrypted data).
// - Messages are AES-256-GCM encrypted with the same key: anything else posted
//   there fails to decrypt and is ignored. Each message is processed once.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { log } from './log.js';
import { INBOX_SERVERS } from '../src/services/inboxServers.js';
import { slimCheck } from '../src/services/chatView.js';

const MAX_AGE = 24 * 3600 * 1000;

/** The private ntfy topic for this dashboard key. */
export const inboxTopic = key => 'abm-' + crypto.createHmac('sha256', key).update('copy-inbox').digest('hex').slice(0, 32);

/** Where the engine leaves its chat answers for the page: GitHub serves the dashboard data up to 5 minutes late, this arrives at once. */
export const answersTopic = key => 'abm-' + crypto.createHmac('sha256', key).update('chat-answers').digest('hex').slice(0, 32);

// ntfy keeps messages up to 4096 characters.
const LIMIT = 4000;
/** One answer as sealed messages that fit: whole, else without the reasons on the card (they come with the next dashboard data), else line by line. */
export function sealAnswer(key, { messages, reacts }) {
  const seal = (list, r = {}) => sealMessage(key, { messages: list, reacts: r });
  const whole = seal(messages, reacts);
  if (whole.length <= LIMIT) return [whole];
  const slim = messages.map(m => m.check ? { ...m, check: slimCheck(m.check) } : m), short = seal(slim, reacts);
  return short.length <= LIMIT ? [short] : slim.map((m, i) => seal([m], i ? {} : reacts)).filter(s => s.length <= LIMIT);
}

/** Send new chat answers (chatroom.js takeFresh) to the page, encrypted, through every message server. True when one took them all. */
export async function postAnswers(key, answers, { servers = INBOX_SERVERS, post, retryAfter = 6000 } = {}) {
  if (!answers.length) return false;
  const send = post || (async (server, body) => { const r = await fetch(server + '/' + answersTopic(key), { method: 'POST', body, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('HTTP ' + r.status); });
  const sealed = answers.flatMap(a => sealAnswer(key, a));
  const done = await Promise.all(servers.map(async server => {
    // "Too many requests" passes after a few seconds: one more try.
    const deliver = s => send(server, s).catch(async error => { if (!/429/.test(error.message)) throw error; await new Promise(r => setTimeout(r, retryAfter)); await send(server, s); });
    try { for (const s of sealed) await deliver(s); return true; } catch (error) { log.warn('Chat answers: ' + server + ' did not take them: ' + error.message); return false; }
  }));
  return done.some(Boolean);
}

const seenKey = (server, id) => server === 'https://ntfy.sh' ? id : server + '|' + id;
const sinceTime = (inbox, server, now = Date.now()) => inbox?.sinceBy?.[server] ?? Math.floor((now - MAX_AGE) / 1000);

/**
 * Listens to the inbox for at most `ms`: one open connection per message server instead of asking again and again.
 * Gives { server: [ntfy lines] } soon after the first new message (what else comes in `settle` ms goes with it), or null
 * when the time is up. processInbox takes the lines as its `fetchLines`.
 */
export async function listenInbox({ key, inbox, ms, servers = INBOX_SERVERS, open = fetch, settle = 3000, again = 15000 }) {
  const stop = new AbortController(), lines = Object.fromEntries(servers.map(s => [s, []])), ended = new Promise(resolve => stop.signal.addEventListener('abort', resolve));
  let timer = setTimeout(() => stop.abort(), ms), heard = false;
  const take = (server, line) => {
    let event; try { event = JSON.parse(line); } catch { return; }
    if (event.event !== 'message' || inbox?.seen?.includes(seenKey(server, event.id))) return;
    lines[server].push(line);
    if (!heard) { heard = true; clearTimeout(timer); timer = setTimeout(() => stop.abort(), settle); }
  };
  const listen = async server => {
    while (!stop.signal.aborted) {
      try {
        const response = await open(server + '/' + inboxTopic(key) + '/json?since=' + sinceTime(inbox, server), { signal: stop.signal });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        let text = ''; const decoder = new TextDecoder();
        for await (const chunk of response.body) { const parts = (text + decoder.decode(chunk, { stream: true })).split('\n'); text = parts.pop(); for (const line of parts) take(server, line); }
      } catch { /* refused, broken or time is up */ }
      if (heard) return;
      await Promise.race([ended, new Promise(resolve => setTimeout(resolve, again))]);
    }
  };
  for (const server of servers) listen(server);
  await ended;
  clearTimeout(timer);
  return heard ? lines : null;
}

/** Decrypt one message from the page: { v: 1, iv, data } with gzip-compressed JSON inside. */
export function openMessage(key, text) {
  const box = JSON.parse(text);
  if (box?.v !== 1 || typeof box.iv !== 'string' || typeof box.data !== 'string') throw new Error('not a ticket message');
  const body = Buffer.from(box.data, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(body.subarray(body.length - 16));
  const zipped = Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]);
  return JSON.parse(zlib.gunzipSync(zipped, { maxOutputLength: 200000 }).toString('utf8'));
}

/** Seal a message the way the page does (used by tests). */
export function sealMessage(key, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const zipped = zlib.gzipSync(JSON.stringify(value));
  const body = Buffer.concat([cipher.update(zipped), cipher.final(), cipher.getAuthTag()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), data: body.toString('base64') });
}

/**
 * Read new messages from the inbox and save each ticket with `place` (the
 * engine's placeCopy). Results are kept in state.copyLog for the page and sent
 * with `notify`. `fetchLines` returns ntfy's JSON lines (injectable for tests).
 */
export async function processInbox({ key, state, place, game, chat, notify, servers = INBOX_SERVERS, fetchLines, now = Date.now() }) {
  const topic = inboxTopic(key);
  state.inbox ||= { since: Math.floor((now - MAX_AGE) / 1000), seen: [] };
  // Each server keeps its own "read up to" time; ntfy.sh's is the old single one.
  state.inbox.sinceBy ||= { 'https://ntfy.sh': state.inbox.since };
  state.inbox.requests ||= [];
  state.copyLog ||= [];
  const sinceOf = server => sinceTime(state.inbox, server, now);
  const ask = server => fetch(server + '/' + topic + '/json?poll=1&since=' + sinceOf(server), { signal: AbortSignal.timeout(15000) });
  const read = fetchLines || (async server => {
    let res = await ask(server);
    // "Too many requests" passes after a few seconds: one more try.
    if (res.status === 429) { await new Promise(resolve => setTimeout(resolve, 6000)); res = await ask(server); }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.text()).split('\n').filter(Boolean);
  });
  const events = [];
  let reached = 0;
  for (const server of servers) {
    let lines;
    try { lines = await read(server); reached++; } catch (error) { log.warn('Inbox ' + server + ' unavailable: ' + error.message); continue; }
    for (const line of lines) {
      try { const event = JSON.parse(line); if (event.event === 'message' && event.id) events.push({ server, event }); } catch { /* not a message */ }
    }
  }
  if (!reached) return [];
  const done = [];
  for (const { server, event } of events.sort((a, b) => (a.event.time || 0) - (b.event.time || 0))) {
    const seenId = seenKey(server, event.id);
    if (state.inbox.seen.includes(seenId)) continue;
    state.inbox.seen = [...state.inbox.seen, seenId].slice(-300);
    state.inbox.sinceBy[server] = Math.max(sinceOf(server), Number(event.time) || 0);
    if (server === 'https://ntfy.sh') state.inbox.since = state.inbox.sinceBy[server];
    let request;
    try { request = openMessage(key, event.message); } catch { continue; } // not ours: ignore quietly
    // The same request on two servers (or sent twice) is handled once.
    if (!request?.id || state.inbox.requests.includes(request.id) || state.copyLog.some(c => c.id === request.id) || !(now - Number(request.at) < MAX_AGE)) continue;
    state.inbox.requests = [...state.inbox.requests, request.id].slice(-300);
    // Weekly game picks (fun page): saved as of the moment they were sent, so a pick sent before kick-off counts.
    if (request.kind === 'game') {
      try { const r = game?.({ week: request.week, picks: request.picks, at: Number(request.at) }); log.info('Game inbox: ' + (r?.saved ?? 0) + ' picks saved'); }
      catch (error) { log.warn('Game inbox: ' + error.message); }
      continue;
    }
    // Messages, votes and reactions in the fun page's chats.
    if (request.kind === 'chat') {
      try { chat?.({ ...request.action, id: request.id, at: Number(request.at) }); } catch (error) { log.warn('Chat inbox: ' + error.message); }
      continue;
    }
    const entry = { id: String(request.id).slice(0, 64), at: new Date(now).toISOString(), sentAt: new Date(Number(request.at)).toISOString() };
    try {
      const ticket = await place({ text: String(request.text || ''), stake: request.stake, bookmaker: request.bookmaker,
        skipProblems: Boolean(request.skipProblems), payout: request.payout });
      const matches = new Set(ticket.selections.map(s => s.matchId)).size;
      Object.assign(entry, { ok: true, ticketId: ticket.id, message: matches + ' matches at odds ' + ticket.totalOdds + ', stake ' + ticket.stake +
        ' RON' + (ticket.leftOut ? ', ' + ticket.leftOut + ' left out' : '') + ', pays ' + Number(ticket.potentialReturn).toFixed(2) + ' RON' });
    } catch (error) {
      Object.assign(entry, { ok: false, message: String(error.message || 'Could not copy the ticket').slice(0, 300) });
    }
    state.copyLog = [entry, ...state.copyLog].slice(0, 15);
    done.push(entry);
    await notify?.({ title: entry.ok ? 'Ticket copied' : 'Ticket not copied', body: entry.message });
    log.info('Copy inbox: ' + (entry.ok ? 'saved ' : 'refused ') + entry.message);
  }
  return done;
}
