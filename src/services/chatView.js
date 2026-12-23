// What the chat page shows: the evening chats and the live messages as one timeline per room, plus what this
// device has sent but the engine has not read yet (online that takes up to one engine round).
import { AIS } from './aiCatalog.js';

const DAY = 86400000;
const KEYS = { out: 'abm-chat-out', mine: 'abm-chat-mine', read: 'abm-chat-read' };
const load = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) || empty; } catch { return empty; } };
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window: nothing is remembered */ } };
const name = key => AIS[key]?.name || key;

/** Private chat with one AI: "you-elo" -> "elo". */
export const privateWith = room => String(room || '').startsWith('you-') ? room.slice(4) : null;

/** An evening chat is written in one go; on the page its lines arrive over the minutes before it was saved. */
const lineTime = (chat, i) => Date.parse(chat.at) - (chat.lines.length - i) * 47000;

/** An old card keeps its numbers and votes, not every reason (the engine's state would grow without end). */
export const slimCheck = check => ({ ...check, legs: check.legs.map(({ scouts: _scouts, form: _form, votes, ...l }) => ({ ...l, votes: votes?.map(({ key, vote, bet }) => ({ key, vote, ...(bet && { bet }) })) })) });

/**
 * The published chats plus the answers that arrived since (online the published data is up to 20 minutes old).
 * `answers` = [{ messages, reacts }]; what is already published wins, only the "read" mark is added.
 */
export function withAnswers(social, answers) {
  if (!social || !answers?.length) return social;
  const live = new Map((social.live || []).map(m => [m.id, m])), reacts = { ...social.reacts };
  for (const a of answers) {
    for (const m of a.messages || []) if (m?.id && m.room) live.set(m.id, { ...m, ...live.get(m.id) });
    for (const [id, r] of Object.entries(a.reacts || {})) reacts[id] ||= r;
  }
  return { ...social, live: [...live.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), reacts };
}
/** True while something this device sent in the last hours has no answer yet. */
export function awaiting(social, now = Date.now()) {
  const live = new Map((social?.live || []).map(m => [m.id, m]));
  return load(KEYS.out, []).some(m => !m.failed && m.at > now - DAY / 8 && !live.get('you:' + m.id)?.seen);
}

/** The AIs' own conversations (server/talk.js) are saved in one go; each line shows when its time comes. */
const unsaid = (m, now) => String(m.id).startsWith('talk:') && Date.parse(m.at) > now;
/** How long before a line its author is seen typing. */
export const TYPING = 9000;
/** The next line somebody is about to send, in one room or anywhere: { who, room, at, typing } or null. */
export function comingUp(social, room = null, now = Date.now()) {
  const next = (social?.live || []).filter(m => unsaid(m, now) && (!room || m.room === room)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  return next ? { who: next.who, room: next.room, at: Date.parse(next.at), typing: Date.parse(next.at) - now <= TYPING } : null;
}

/** A text in parts, the tags apart: "@Elo ratings, no." -> [{ key: 'elo', text: '@Elo ratings' }, { text: ', no.' }]. "@boss" is the owner. */
export function splitTags(text) {
  if (!String(text).includes('@')) return [{ text: String(text) }];
  const names = [['@boss', 'you'], ...Object.keys(AIS).map(k => ['@' + name(k), k])].sort((a, b) => b[0].length - a[0].length), out = [];
  for (let rest = String(text), plain = ''; ;) {
    const at = rest.indexOf('@');
    if (at < 0) { if (plain + rest) out.push({ text: plain + rest }); return out; }
    const tail = rest.slice(at), hit = names.find(([n]) => tail.toLowerCase().startsWith(n.toLowerCase()) && !/^[\p{L}\p{N}]/u.test(tail.slice(n.length)));
    plain += rest.slice(0, at);
    if (!hit) { plain += '@'; rest = tail.slice(1); continue; }
    if (plain) out.push({ text: plain });
    out.push({ key: hit[1], text: tail.slice(0, hit[0].length) });
    plain = ''; rest = tail.slice(hit[0].length);
  }
}

/** All messages of all rooms: Map room -> [{ id, who, at, text, ... }], oldest first. */
export function timelines(social, now = Date.now()) {
  const rooms = new Map(), put = (room, m) => { if (!rooms.has(room)) rooms.set(room, []); rooms.get(room).push(m); };
  for (const c of social?.chats || []) c.lines.forEach((l, i) => put(c.room, { id: c.id + '#' + i, who: l.who, text: l.text, at: lineTime(c, i), by: c.by, ...(l.to !== undefined && { reply: c.id + '#' + l.to }) }));
  for (const m of social?.live || []) if (!unsaid(m, now)) put(m.room, { ...m, at: Date.parse(m.at) });
  for (const s of social?.syndicates || []) for (const m of s.log) put('syn-' + s.id, { ...m, at: Date.parse(m.at) });
  const known = new Set((social?.live || []).map(m => m.id));
  for (const m of load(KEYS.out, [])) if (!known.has('you:' + m.id) && m.at > now - 2 * DAY) put(m.room, { id: 'you:' + m.id, who: 'you', text: m.text, reply: m.reply, at: m.at, state: m.failed ? 'failed' : now - m.at > DAY / 12 ? 'late' : 'sending', error: m.failed });
  for (const l of rooms.values()) l.sort((a, b) => a.at - b.at);
  return rooms;
}

/** The chats in the list: open rooms first, then private chats, then the ones the owner may only read. */
export function chatList(social, ais, born = []) {
  const all = timelines(social), open = social?.rooms || [], retired = new Set(born.filter(b => b.retired).map(b => b.key));
  const last = id => all.get(id)?.at(-1) || null, byLast = (a, b) => (b.last?.at || 0) - (a.last?.at || 0) || a.title.localeCompare(b.title);
  const groups = open.map(r => ({ ...r, kind: 'room', last: last(r.id) }));
  const people = Object.keys(AIS).filter(k => ais?.[k] && (!retired.has(k) || all.has('you-' + k)))
    .map(k => ({ id: 'you-' + k, kind: 'private', who: k, title: name(k), note: AIS[k].method, members: [k], closed: retired.has(k), last: last('you-' + k) })).sort(byLast);
  const joint = (social?.syndicates || []).map(s => ({ id: 'syn-' + s.id, kind: 'syndicate', title: s.name, members: s.members, closed: true, pot: s.pot, ended: s.status === 'ended', last: last('syn-' + s.id),
    note: s.status === 'ended' ? 'This syndicate has split up.' : 'Their own chat. You are only listening.' })).sort((a, b) => a.ended - b.ended || byLast(a, b));
  const seen = new Map();
  for (const c of social?.chats || []) if (!open.some(r => r.id === c.room) && !seen.has(c.room)) seen.set(c.room, { id: c.room, kind: 'listen', title: c.title, note: c.dm ? 'Their private chat. You are only listening.' : 'This room has closed.', members: [...new Set(c.lines.map(l => l.who))], closed: true, last: last(c.room) });
  return [...groups, ...joint, ...people, ...[...seen.values()].sort(byLast)];
}

/** A group's small statistic: messages per day (last 14), this week, reactions, and each member's share, the most active first. */
export function roomActivity(messages, members, reacts = {}, now = Date.now()) {
  const said = (messages || []).filter(m => !m.event), key = at => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Europe/Bucharest' });
  const perDay = new Map(), by = new Map(members.map(k => [k, { key: k, count: 0, last: null }]));
  for (const m of said) {
    perDay.set(key(m.at), (perDay.get(key(m.at)) || 0) + 1);
    if (!by.has(m.who)) by.set(m.who, { key: m.who, count: 0, last: null });
    const p = by.get(m.who); p.count++; p.last = Math.max(p.last || 0, m.at);
  }
  const days = Array.from({ length: 14 }, (_, i) => { const at = now - (13 - i) * DAY; return { at, count: perDay.get(key(at)) || 0 }; });
  return { total: said.length, week: days.slice(-7).reduce((s, d) => s + d.count, 0), days,
    reactions: said.reduce((s, m) => s + Object.values(reacts[m.id] || {}).reduce((n, who) => n + who.length, 0), 0),
    people: [...by.values()].sort((a, b) => b.count - a.count || name(a.key).localeCompare(name(b.key))) };
}

/**
 * What an AI is doing right now, from work that really ran: { text, busy }. Busy = the night school or a price waiting for its second look.
 * Otherwise its last look at the prices, or the last refit of its ratings; null when nothing is known.
 */
export function statusOf(account, key, now = Date.now()) {
  const job = account?.research?.job, clock = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
  if (job?.key === key) return { busy: true, study: true, short: job.doing + '…', text: job.doing + ', season ' + Math.min(job.of, job.done + 1) + ' of ' + job.of };
  const lab = key === 'alchemist' && account?.alchemy;
  if (lab && lab.at && now - lab.at < 40 * 60000) return { busy: true, study: true, short: 'trying new ideas…', text: 'trying new strategies on old seasons, ' + lab.tried.toLocaleString('en-US') + ' so far' };
  if (lab) return lab.tried ? { busy: false, text: lab.tried.toLocaleString('en-US') + ' ideas tried, ' + lab.exams.length + (lab.exams.length === 1 ? ' exam' : ' exams') + ' taken' } : null;
  if (account?.rare?.checking?.includes(key)) return { busy: true, short: 'double-checking a price…', text: 'waiting to check a price again' };
  const models = account?.engine?.models, fitted = models?.fittedAt, scan = account?.ais?.[key]?.lastScan, today = at => at && now - at < DAY;
  if (['elo', 'poisson'].includes(key) && today(fitted) && models.results) return { busy: false, text: 'ratings updated at ' + clock(fitted) + ' from ' + models.results.toLocaleString('en-US') + ' results' };
  return today(scan) ? { busy: false, text: 'checked the prices at ' + clock(scan) } : null;
}

/* ---- read and unread, on this device ---- */
export const readMarks = () => load(KEYS.read, null);
export function markRead(room, at) {
  const marks = readMarks() || { since: Date.now() - DAY };
  if ((marks[room] || 0) >= at) return false;
  store(KEYS.read, { ...marks, [room]: at });
  return true;
}
export function unreadIn(messages, room, marks = readMarks()) {
  const from = marks?.[room] || marks?.since || Date.now() - DAY;
  return (messages || []).filter(m => m.who !== 'you' && !m.event && m.at > from).length;
}
export const unreadTotal = social => { const marks = readMarks(); return [...timelines(social)].reduce((s, [room, l]) => s + unreadIn(l, room, marks), 0); };

/* ---- sent from this device, not read by the engine yet ---- */
export function remember(message) { store(KEYS.out, [...load(KEYS.out, []).filter(m => m.id !== message.id && m.at > Date.now() - 2 * DAY), message].slice(-60)); }
export function forget(id) { store(KEYS.out, load(KEYS.out, []).filter(m => m.id !== id)); }
const mine = () => load(KEYS.mine, { votes: {}, reacts: {} });
export function rememberVote(poll, option) { const m = mine(); m.votes[poll] = { option, at: Date.now() }; store(KEYS.mine, m); }
export function rememberReaction(message, reaction) { const m = mine(); m.reacts[message] = { reaction, at: Date.now() }; store(KEYS.mine, m); }
const fresh = e => e && Date.now() - e.at < DAY / 12;

/** Reactions on a message as [{ kind, who: [] }], with this device's own unsent change applied. */
export function reactionsOn(social, id) {
  const own = mine().reacts[id], out = {};
  for (const [k, who] of Object.entries(social?.reacts?.[id] || {})) out[k] = fresh(own) ? who.filter(w => w !== 'you') : [...who];
  if (fresh(own) && own.reaction) (out[own.reaction] ||= []).push('you');
  return Object.entries(out).filter(([, who]) => who.length).map(([kind, who]) => ({ kind, who }));
}
/** The owner's answer to an AI's yes or no question, with this device's own unsent answer applied. */
export const answerTo = message => { const own = mine().votes[message.id]; return message.ask.answer || (fresh(own) ? own.option : null); };
/** The votes of a poll, with this device's own unsent vote applied. */
export function votesOf(message) {
  const own = mine().votes[message.id];
  const votes = { ...message.poll.votes, ...(fresh(own) ? { you: own.option } : {}) };
  if (!votes.you) delete votes.you;   // a vote that could not be sent was taken back
  return votes;
}
