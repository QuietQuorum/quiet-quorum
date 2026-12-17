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

const MAX_AGE = 24 * 3600 * 1000;

/** The private ntfy topic for this dashboard key. */
export const inboxTopic = key => 'abm-' + crypto.createHmac('sha256', key).update('copy-inbox').digest('hex').slice(0, 32);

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
  const sinceOf = server => state.inbox.sinceBy[server] ?? Math.floor((now - MAX_AGE) / 1000);
  const read = fetchLines || (async server => {
    const res = await fetch(server + '/' + topic + '/json?poll=1&since=' + sinceOf(server), { signal: AbortSignal.timeout(15000) });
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
    const seenId = server === 'https://ntfy.sh' ? event.id : server + '|' + event.id;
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
