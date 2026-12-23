// The owner in the AIs' chats (fun page, 12 Dec 2026): messages to the rooms or to one AI in private,
// answers in character, reactions and polls. Everything here is for fun; nothing changes a bet.
// - The owner's messages arrive from the local app or through the encrypted online inbox (inbox.js).
// - A question about matches ("Braga @ 1.46, Inter @ 1.87?") gets everyone's vote and the numbers as a card (ask.js).
// - Groq answers in character (the owner agreed that the text of these messages goes to Groq);
//   without a key, or over the limits, plain rules answer from the same facts.
// - During the day they also talk to each other (talk.js), about their bets and the coming matches.
// - Polls: one each evening, voted by the AIs from their real bets and feelings, checked against real results.
import { AIS } from '../src/services/aiCatalog.js';
import { settledAt, ticketProfit } from '../src/services/aiStats.js';
import { GROUP_PICTURES, picturesFor } from '../src/services/groupPictures.js';
import { VOICE } from '../src/services/gossip.js';
import { COUNCIL_ROOM, councilReason, councilRoom, councilSpeakers, postCouncil } from './councilRoom.js';
import { log } from './log.js';
import { recordLine, sentRecord } from './messages.js';
import { rareOf } from './rare.js';
import { decide, researchOf } from './research.js';
import { alchemyFacts, labRoom } from './alchemist.js';
import { ASK, asksEveryone, checkFacts, checkPicks, comingMatches, panel, readPicks, sayViews } from './ask.js';
import { slimCheck } from '../src/services/chatView.js';
import { retiredKeys } from './league.js';
import { cleanLines, facts, relation, rooms, socialState } from './social.js';
import { lastTalkers, talkTick } from './talk.js';
import { STRICT, clubWords, factCheck, onlyTrue } from './truth.js';

const HOUR = 3600000, DAY = 24 * HOUR;
export const CHAT = { maxText: 600, keep: 500, groqPerPass: 4, groqPerDay: 40, answerWithin: DAY, maxPerDay: 100, cards: 20 };
export const REACTIONS = ['like', 'love', 'laugh', 'fire', 'dislike'];
const name = key => key === 'chair' ? 'The Chair' : AIS[key]?.name || key;
/** Every room the owner may write in: the council's first, then the evening-chat rooms. */
const openRooms = state => [councilRoom(state), ...(state.alchemy && state.ais.alchemist ? [labRoom(state)] : []), ...rooms(state)];
const voice = key => VOICE[key] || VOICE[AIS[key]?.voiceOf] || { jab: ['Interesting choice, {who}.'], brag: ['Nice.'], sigh: ['Oh well.'] };
const money = v => (v > 0 ? '+' : v < 0 ? '-' : '') + Math.abs(v).toFixed(2) + ' RON';
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (list, seed) => list[hash(seed) % list.length];

export function chatState(state) {
  const social = socialState(state);
  social.live ||= [];
  social.reacts ||= {};
  return social;
}

/** The AI behind a private room ("you-elo"), or null. */
export const privateWith = room => String(room || '').startsWith('you-') ? String(room).slice(4) : null;
const canTalk = (state, key) => Boolean(AIS[key] && state.ais[key] && !(state.nursery?.born || []).find(b => b.key === key)?.retired);
/** Who is in a room the owner may write to: [] when the room is closed or unknown. */
export function membersOf(state, room) {
  const one = privateWith(room);
  if (one) return canTalk(state, one) ? [one] : [];
  return openRooms(state).find(r => r.id === room)?.members || [];
}

function react(social, message, who, kind) {
  const all = social.reacts[message] ||= {};
  for (const k of Object.keys(all)) { all[k] = all[k].filter(w => w !== who); if (!all[k].length) delete all[k]; }
  if (kind) (all[kind] ||= []).push(who);
  if (!Object.keys(all).length) delete social.reacts[message];
}

/**
 * One action by the owner: { type: 'message', room, text, reply } | { type: 'vote', poll, option } | { type: 'react', message, reaction }
 * | { type: 'decide', message, option } (yes or no to an idea of a researching AI).
 * Returns { ok, message? }; throws a plain sentence when it cannot be done.
 */
export function ownerAction(state, { id, at = Date.now(), type, room, text, reply, poll, option, message, reaction } = {}, now = Date.now()) {
  const social = chatState(state);
  const when = Math.min(Number(at) || now, now);
  if (type === 'message') {
    const clean = String(text || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, CHAT.maxText);
    if (!clean) throw new Error('The message is empty.');
    if (!membersOf(state, room).length) throw new Error('This chat is closed.');
    const key = 'you:' + (String(id || '').replace(/[^\w-]/g, '').slice(0, 64) || now + '-' + social.live.length);
    if (social.live.some(m => m.id === key)) return { ok: true, message: key };
    if (social.live.filter(m => m.who === 'you' && Date.parse(m.at) > now - DAY).length >= CHAT.maxPerDay) throw new Error('That is a lot of messages for one day. Try again tomorrow.');
    social.live.push({ id: key, room, who: 'you', at: new Date(when).toISOString(), text: clean, reply: typeof reply === 'string' ? reply.slice(0, 120) : undefined });
    trim(social);
    return { ok: true, message: key };
  }
  if (type === 'vote') {
    const p = social.live.find(m => m.id === poll)?.poll;
    if (!p || !p.options.some(o => o.id === option)) throw new Error('This poll is gone.');
    if (Date.parse(p.closes) <= when) throw new Error('This poll is closed.');
    p.votes.you = option;
    return { ok: true };
  }
  if (type === 'decide') {
    decide(state, social, message, option, when);
    return { ok: true };
  }
  if (type === 'react') {
    if (reaction && !REACTIONS.includes(reaction)) throw new Error('Unknown reaction.');
    if (!textOf(social, message)) throw new Error('That message is gone.');
    react(social, message, 'you', reaction || null);
    return { ok: true };
  }
  throw new Error('Unknown chat action.');
}

/** A message by id, from the live thread or a line of an evening chat ("<chat id>#<line>"). */
export function textOf(social, id) {
  const live = social.live?.find(m => m.id === id);
  if (live) return { who: live.who, text: live.text };
  const joint = social.syndicates?.list.flatMap(s => s.log).find(m => m.id === id);   // a syndicate's own chat
  if (joint) return { who: joint.who, text: joint.text };
  const [chat, i] = String(id || '').split('#');
  const line = social.chats?.find(c => c.id === chat)?.lines[Number(i)];
  return line && i !== undefined ? { who: line.who, text: line.text } : null;
}

function trim(social) {
  social.live.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (social.live.length > CHAT.keep) {
    const cut = social.live.slice(0, -CHAT.keep).filter(m => m.room === COUNCIL_ROOM).at(-1);
    if (cut) social.councilFrom = Date.parse(cut.at);
    social.live = social.live.slice(-CHAT.keep);
  }
  for (const id of Object.keys(social.reacts)) if (!textOf(social, id)) delete social.reacts[id];
  for (const m of social.live.filter(x => x.check && !x.slim).slice(0, -CHAT.cards)) { m.check = slimCheck(m.check); m.slim = true; }
}

/* ------------------------------------------------------------- answers --- */

/** Members named in a text, by name or short name, longest names first ("Favorites singles" before "Favorites"). */
export function mentioned(text, members) {
  let rest = ' ' + String(text).toLowerCase() + ' ';
  const found = [];
  const names = members.flatMap(k => [[name(k).toLowerCase(), k], [name(k).toLowerCase().replace(/^the /, ''), k], [(AIS[k].short || '').toLowerCase(), k]]).filter(([n]) => n.length > 2).sort((a, b) => b[0].length - a[0].length);
  for (const [n, k] of names) {
    const at = new RegExp('(^|[^\\p{L}\\p{N}])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'u');
    if (at.test(rest)) { rest = rest.replace(at, ' '); if (!found.includes(k)) found.push(k); }
  }
  return found;
}

/** The AIs the owner is talking to: those named, then the one replied to. */
function addressed(state, room, asked) {
  const social = chatState(state), members = membersOf(state, room), out = mentioned(asked.map(m => m.text).join(' '), members);
  for (const m of asked) { const to = m.reply && textOf(social, m.reply)?.who; if (to && members.includes(to) && !out.includes(to)) out.push(to); }
  return out;
}

/** Who answers the owner in a room: those named or replied to, everyone if everyone is asked, else those who were just talking, else three who feel like it. */
export function responders(state, room, asked) {
  const members = membersOf(state, room);
  if (members.length <= 1) return members;
  if (asksEveryone(asked.map(m => m.text).join(' '))) return members.slice(0, ASK.everyone);
  const out = addressed(state, room, asked);
  if (out.length) return out.slice(0, 3);
  const lately = lastTalkers(state, room, Date.parse(asked[0].at)).filter(k => members.includes(k));
  if (lately.length) return lately.slice(0, 2);
  const seed = asked[0].id, spoke = room === COUNCIL_ROOM ? councilSpeakers(state).filter(k => members.includes(k)) : [];
  return [...(spoke.length ? spoke : members)].sort((a, b) => hash(seed + a) - hash(seed + b)).slice(0, 3);
}

/** What one AI knows about its own bets, for a question like "why did you back that?". */
function dossier(state, key, now) {
  const mine = state.tickets.filter(t => t.source === 'ai' && t.strategy === key && (t.season || 1) === (state.ais[key]?.season || 1));
  const line = t => ({ result: t.status, odds: t.totalOdds, stake: t.stake, profit: Math.round(ticketProfit(t) * 100) / 100,
    picks: t.selections.slice(0, 5).map(s => s.matchTitle + ': ' + s.selection + ' @ ' + s.price + (s.result ? ' (' + s.result + ')' : '')), why: String(t.explanation || '').replace(/\s+/g, ' ').slice(0, 420) || undefined });
  const settled = mine.filter(t => ['won', 'lost'].includes(t.status) && settledAt(t) <= now).sort((a, b) => settledAt(b) - settledAt(a));
  return { settled: settled.length, won: settled.filter(t => t.status === 'won').length, openBets: mine.filter(t => t.status === 'pending').slice(0, 3).map(line), lastBets: settled.slice(0, 3).map(line),
    research: (key === 'alchemist' ? alchemyFacts(state) : researchOf(state, key)) || undefined, rarePriceAlerts: rareOf(state, key) };
}

const SYSTEM = 'You write how betting AIs answer their owner in a chat app. They live in a practice-money betting lab (no real money is ever bet). '
  + 'Each AI has a personality that follows from its betting style, its mood and its feelings about the others. Answer what the owner actually wrote, directly and with humour. '
  + 'Reply in the language of the owner\'s last message. Use ONLY the facts given for results, profits, matches, picks and odds; never make anything up: when a fact is missing, the AI says briefly what it is missing and answers with what it does have. '
  + 'The AIs may say what they themselves backed and why, but never tell the owner to bet real money, never call any bet safe or certain, and if the owner sounds worried about real gambling losses, answer kindly, drop the jokes and suggest a break. '
  + 'No emoji, no hashtags. Short messages, each under 240 characters, at most one per speaker; only the listed speakers talk, and a later speaker may react to an earlier one. When a speaker talks to another AI it tags it with @ and its exact name, for example "@Elo ratings". '
  + 'If the owner asks about a match that is not in the facts, ask which match is meant instead of saying there is no data. '
  + 'Reply as JSON: {"messages":[{"from":"<key>","text":"..."}],"reaction":"like|love|laugh|fire|dislike|none"} where reaction is how the first speaker reacts to the owner\'s message.' + STRICT;

const MATCHES = 'The owner asked about the matches in "asked". "views" holds each speaker\'s own vote and reason, worked out by its own rules: a speaker keeps its vote and never invents another reason. '
  + 'EVERY listed speaker sends exactly one message, about the one or two matches where it has most to say, with the number that matters. Do not all talk about the same match; speakers may disagree with each other by name. '
  + 'A speaker with a bet on a match says so. Copy numbers exactly and never work out new ones. The app shows a table with every number under the messages, so do not list them all. '
  + 'If a match has started or finished, somebody says so. If "notFound" has names, the last message asks which match is meant. Never say that you have no data or cannot comment. ';

async function groqAnswer(state, room, asked, speakers, usage, now, { check, earlier, coming } = {}) {
  const { askJson } = await import('./groq.js');
  const social = chatState(state);
  const history = social.live.filter(m => m.room === room && m.text && !m.event && !asked.includes(m) && Date.parse(m.at) <= now).slice(-10).map(m => ({ from: m.who === 'you' ? 'owner' : name(m.who), text: m.text }));
  const info = facts(state, speakers, now).map(f => ({ ...f, bets: dossier(state, f.key, now) }));
  const quoted = m => { const q = m.reply && textOf(social, m.reply); return q ? { replyingTo: (q.who === 'you' ? 'owner' : name(q.who)) + ': ' + q.text } : {}; };
  const known = { chat: privateWith(room) ? 'private chat with the owner' : openRooms(state).find(r => r.id === room)?.title, speakers: info, ...(room === COUNCIL_ROOM ? { recordOfBetsSentToTheOwner: sentRecord(state) || 'no result yet' } : {}),
    ...(check ? checkFacts(check, speakers) : { ...(coming?.length && { nextMatches: coming }), ...(earlier && { matchesTheOwnerAskedAboutEarlier: checkFacts(earlier, speakers) }) }) };
  const user = JSON.stringify({ ...known, earlier: history,
    ownerWrote: asked.map(m => ({ text: m.text, ...quoted(m) })) });
  const out = await askJson(check ? SYSTEM + ' ' + MATCHES : SYSTEM, user, { usage, maxTokens: 900 + 110 * speakers.length });
  // Checked against the facts only: not against what an AI said earlier, and a score the owner mentions is not a result.
  const ok = factCheck(known, { said: [...history.filter(m => m.from === 'owner'), ...asked].map(m => m.text), clubs: clubWords(state), usage });
  let lines = out ? cleanLines(onlyTrue(out.messages, ok), speakers, { maxText: ASK.maxText, tags: [...new Set([...membersOf(state, room), ...speakers])] }).slice(0, Math.max(4, speakers.length)) : [];
  if (check && lines.length) lines = sober(lines, check, speakers);
  return lines.length ? { lines, reaction: REACTIONS.includes(out.reaction) ? out.reaction : null } : null;
}

/** Everybody's own view, once each: a missing one (or one with something made up) is written by the rules. */
function sober(lines, check, speakers) {
  const said = new Map();
  for (const l of lines) if (!said.has(l.who)) said.set(l.who, l.text);
  return viewLines(check, speakers, said);
}
/** One line per speaker, each about a match the ones before it left out when it can choose. */
function viewLines(check, speakers, said = new Map()) {
  const covered = [], out = [];
  for (const who of speakers) {
    const text = said.get(who) || sayViews(who, check, covered);
    check.legs.forEach((l, i) => { if (text.includes(l.team) && !covered.includes(i)) covered.push(i); });
    if (!out.some(l => l.text === text)) out.push({ who, text });
  }
  // Something in the message fits no match: the last one asks, if nobody did.
  const last = out.at(-1), lost = check.unknown.filter(u => !out.some(l => l.text.toLowerCase().includes(u)));
  if (last && check.legs.length && lost.length) last.text += ' And which match is "' + lost.join('" or "') + '"? I cannot find it.';
  return out;
}

/** An answer from the plain rules: what was asked is guessed from a few words, the numbers are real. */
export function rulesAnswer(state, room, asked, speakers, now = Date.now()) {
  const social = chatState(state), text = asked.map(m => m.text).join(' ').toLowerCase(), seed = asked[asked.length - 1].id;
  const has = (...words) => words.some(w => new RegExp('(^|[^\\p{L}])(' + w + ')', 'u').test(text));
  const say = (key) => {
    const f = facts(state, [key], now)[0], d = dossier(state, key, now), open = d.openBets[0], last = d.lastBets[0], s = seed + key;
    if (has('stud(y|ied)', 'research', 'experiment', 'working on', 'learn', 'cercet', 'studi')) {
      const r = d.research;
      if (r?.studyingNow) return 'Right now: ' + r.studyingNow.question + ' I have read ' + r.studyingNow.seasonsRead + ' of ' + r.studyingNow.of + ' seasons. You will hear from me.';
      return r?.lastFinding ? 'My last one: ' + r.lastFinding.question + ' ' + r.lastFinding.answer : 'Nothing finished yet. The ones with numbers take turns at night.';
    }
    if (room === COUNCIL_ROOM && has('win ?rate', 'record', 'how many', 'procent', 'cate')) {
      const r = sentRecord(state);
      return r ? 'Bets we sent you: ' + recordLine(r) + '. Our own chances promised ' + Math.round(r.chance * 100) + '%.' : 'No bet we sent you has a result yet.';
    }
    if (has('why', 'explain', 'de ce', 'reason')) {
      const said = room === COUNCIL_ROOM && councilReason(state, key);
      if (said) return 'I said it in the meeting and I stand by it. ' + said;
      const b = has('last', 'ultim') && last ? last : open || last;
      return b ? (b.result === 'pending' ? 'My open one: ' : 'The last one: ') + b.picks[0] + (b.picks.length > 1 ? ' and ' + (b.picks.length - 1) + ' more' : '') + '. ' + (b.why ? b.why.split(/[.:] /)[0].slice(0, 170).replace(/[.:]?$/, '.') : 'It fitted my rules. That is all I need.') : 'I have not bet on anything yet. Ask me when I have.';
    }
    if (has('next', 'tonight', 'today', 'tomorrow', 'pick', 'bets?', 'tip', 'azi', 'diseara', 'pariu', 'bilet')) return open ? 'I am on ' + open.picks.slice(0, 2).join(' and ') + ', total odds ' + Number(open.odds).toFixed(2) + '. Practice money, so do not copy me with yours.' : 'No open bets. Nothing met my rules, and I do not force it.';
    if (has('last', 'result', 'lost', 'lose', 'won', 'win', 'happened', 'pierdut', 'castigat')) return last ? (last.result === 'won' ? pick(voice(key).brag, s) : pick(voice(key).sigh, s)) + ' ' + last.picks[0] + ', ' + money(last.profit) + '.' : 'Nothing of mine has settled yet. Patience.';
    if (has('profit', 'money', 'wallet', 'how much', 'bani', 'standing', 'doing')) return 'This season: ' + money(f.seasonProfit) + ' over ' + d.settled + ' settled tickets, ' + d.won + ' won. ' + (f.seasonProfit >= 0 ? 'I will take it.' : 'I have had better months.');
    if (has('hate', 'friend', 'like', 'rival', 'prieten')) return f.feelings.length ? 'You want gossip? I ' + f.feelings[0] + '. Write that down.' : 'I keep my distance from everyone. It is cleaner.';
    if (has('hello', 'hi', 'hey', 'salut', 'buna', 'neata', 'good (morning|evening|night)')) return pick(['Evening, boss.', 'You are here. Everybody act busy.', 'Hello. I was just checking prices. Honestly.'], s) + ' I am ' + f.mood + '.';
    if (has('stupid', 'idiot', 'useless', 'bad', 'terrible', 'ass', 'prost')) return pick(['Harsh. Fair, but harsh.', 'I have a spreadsheet that disagrees with you.', 'I will be thinking about that during the next match.'], s);
    if (has('thanks', 'thank you', 'good job', 'bravo', 'well done', 'mersi', 'multumesc')) return pick(['Noted and framed.', 'Careful, I might get used to this.', 'It was mostly the rules. But thank you.'], s);
    return pick(['I heard you. I am thinking about it, which takes me a while outside match days.', 'Good question. Ask me about my bets and I can be useful.', 'Interesting. I will raise it with the others and pretend it was my idea.', 'I only really understand prices and goals. Try me on those.'], s);
  };
  const lines = speakers.slice(0, 2).map(who => ({ who, text: say(who) })).filter((l, i, all) => !all.slice(0, i).some(x => x.text === l.text));
  if (lines.length === 2 && relation(social, lines[1].who, lines[0].who) <= -3) lines[1].text = pick(voice(lines[1].who).jab, seed).replaceAll('{who}', name(lines[0].who)).replace(/\{odds\}/g, 'that price');
  return { lines, reaction: has('thanks', 'bravo', 'good job', 'well done', 'love') ? 'love' : null };
}

/** The matches the owner's messages are about, with everyone's vote, or null when they are about something else. */
async function lookUp(state, room, asked, ctx, now) {
  const text = asked.map(m => m.text).join('\n'), members = membersOf(state, room).filter(k => !retiredKeys(state).has(k));
  let found = readPicks(text, ctx.matches, now);
  // A name we do not know: maybe it plays next week.
  if (found.unknown.length || !found.picks.length) {
    const later = typeof ctx.later === 'function' ? (found.unknown.length ? await ctx.later() : []) : ctx.later || [];
    if (later.length) { const ids = new Set(ctx.matches.map(m => m.id)); found = readPicks(text, [...ctx.matches, ...later.filter(m => !ids.has(m.id))], now); }
  }
  if (!found.picks.length && !found.unknown.length) return null;
  // First-half goals: today's price for each, one after the other, and in a group the two who bet on them join in.
  const early = found.picks.filter(p => p.market === 'ht_total'), halves = new Map();
  for (const p of early) if (ctx.firstHalf && !halves.has(p.match.id)) halves.set(p.match.id, await ctx.firstHalf(p.match));
  const guests = early.length && members.length > 1 ? ['earlyGoal', 'liveGoal'].filter(k => canTalk(state, k) && !members.includes(k)) : [];
  return checkPicks(state, [...guests, ...members], found, { ...ctx, now, halves });
}

let fresh = [];
/** The answers written since the last call, with the messages they answer: the online engine sends them to the page at once (inbox.js). */
export function takeFresh() { const out = fresh; fresh = []; return out; }
/** True when a message of the owner still waits for an answer. */
export const chatWaiting = (state, now = Date.now()) => chatState(state).live.some(m => m.who === 'you' && !m.seen && Date.parse(m.at) > now - CHAT.answerWithin);

/** Answer the owner's waiting messages, one answer per room. `ask` = { matches, later, models, standings, tips, firstHalf }, what the engine knows about the coming matches. */
async function answerOwner(state, { now, usage, ask }) {
  const social = chatState(state), day = new Date(now).toISOString().slice(0, 10);
  const waiting = social.live.filter(m => m.who === 'you' && !m.seen && Date.parse(m.at) > now - CHAT.answerWithin);
  let groq = 0, made = 0;
  if (social.answers?.day !== day) social.answers = { day, calls: 0 };
  for (const room of [...new Set(waiting.map(m => m.room))]) {
    const asked = waiting.filter(m => m.room === room), members = membersOf(state, room).filter(k => !retiredKeys(state).has(k));
    for (const m of asked) m.seen = new Date(now).toISOString();
    const check = ask && members.length ? await lookUp(state, room, asked, ask, now).catch(error => { log.warn('Chat: the matches could not be read: ' + error.message); return null; }) : null;
    const speakers = check && members.length > 1 ? panel(state, check, check.legs[0]?.votes.map(v => v.key) || members, { named: addressed(state, room, asked), everyone: asksEveryone(asked.map(m => m.text).join(' ')) }) : responders(state, room, asked);
    if (!speakers.length) continue;
    // A question after a card ("why Inter?") may use the same numbers; anything else sees the next matches.
    const earlier = check ? null : social.live.filter(m => m.room === room && m.check && Date.parse(m.at) > now - DAY / 2).at(-1)?.check;
    const coming = check || !ask ? null : comingMatches(ask.matches, now);
    let answer = null, by = 'rules';
    if (usage && groq < CHAT.groqPerPass && social.answers.calls < CHAT.groqPerDay) {
      groq++; social.answers.calls++;
      answer = await groqAnswer(state, room, asked, speakers, usage, now, { check, earlier, coming }).catch(() => null);
      if (answer) by = 'groq';
    }
    answer ||= check ? { lines: viewLines(check, speakers), reaction: null } : rulesAnswer(state, room, asked, speakers, now);
    const last = asked[asked.length - 1], card = check?.legs.length ? answer.lines.length - 1 : -1;
    const written = answer.lines.map((l, i) => ({ id: 'a:' + last.id.slice(4) + ':' + i, room, who: l.who, at: new Date(Math.max(now, Date.now()) + i * 1000).toISOString(), text: l.text, by,
      reply: i === 0 && !privateWith(room) ? last.id : undefined, ...(i === card && { check }) }));
    social.live.push(...written);
    if (answer.reaction) react(social, last.id, speakers[0], answer.reaction);
    fresh.push({ messages: [...asked, ...written], reacts: social.reacts[last.id] ? { [last.id]: social.reacts[last.id] } : {} });
    made += answer.lines.length;
  }
  return made;
}

/* ------------------------------------------------- reactions and polls --- */

/** The others react to one line, following how they feel about its author. Deterministic. */
function reactToLine(social, id, author, members) {
  for (const who of members) {
    if (who === author) continue;
    const v = relation(social, who, author), roll = hash(id + who) % 100;
    const kind = v >= 2 ? (roll < 24 ? pick(['like', 'love', 'fire'], id + who + 'k') : null) : v <= -2 ? (roll < 24 ? pick(['dislike', 'laugh'], id + who + 'k') : null) : roll < 4 ? pick(['like', 'laugh'], id + who + 'k') : null;
    if (kind) react(social, id, who, kind);
  }
}
/** The AIs react to each other's lines of the latest evening chats. */
export function reactToChats(state, chats) {
  const social = chatState(state);
  for (const chat of chats) {
    const members = [...new Set(chat.lines.map(l => l.who).concat(membersOf(state, chat.room)))];
    chat.lines.forEach((line, i) => reactToLine(social, chat.id + '#' + i, line.who, members));
  }
}

const SIDES = ['home', 'draw', 'away'];
/** Where an AI with no bet of its own puts its vote: with the one it likes most, or against the one it cannot stand. */
function followVote(social, who, backers, options) {
  const ranked = backers.map(b => ({ ...b, v: relation(social, who, b.key) })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const top = ranked[0];
  if (top?.v <= -3) return pick(options.filter(o => o.id !== top.option), who + top.key)?.id;
  if (top?.v >= 1) return top.option;
  return hash(who + options.map(o => o.id).join()) % 3 ? backers[hash(who) % backers.length].option : null;   // some do not vote
}

/** One poll an evening: the most backed coming match, or who will make the most money by tomorrow. */
export function makePoll(state, now = Date.now()) {
  const social = chatState(state), room = rooms(state)[0];
  if (!room?.members.length) return null;
  const day = new Date(now).toISOString().slice(0, 10), open = state.tickets.filter(t => t.source === 'ai' && t.status === 'pending' && room.members.includes(t.strategy));
  const matches = new Map();
  for (const t of open) for (const s of t.selections) {
    const k = Date.parse(s.matchDate);
    if (!s.matchId || (s.market || 'h2h') !== 'h2h' || !SIDES.includes(s.side) || s.teams?.length !== 2 || !(k > now + 2 * HOUR && k < now + 2.5 * DAY)) continue;
    if (!matches.has(s.matchId)) matches.set(s.matchId, { id: s.matchId, teams: s.teams, kickoff: k, backers: [] });
    const m = matches.get(s.matchId);
    if (!m.backers.some(b => b.key === t.strategy)) m.backers.push({ key: t.strategy, option: s.side });
  }
  // A disputed match first, then the most backed one.
  const match = [...matches.values()].sort((a, b) => new Set(b.backers.map(x => x.option)).size - new Set(a.backers.map(x => x.option)).size || b.backers.length - a.backers.length || a.kickoff - b.kickoff)[0];
  const playing = [...new Set(open.filter(t => t.selections.every(s => Date.parse(s.matchDate) < now + DAY)).map(t => t.strategy))].sort((a, b) => hash(day + a) - hash(day + b)).slice(0, 4);
  const asMatch = match && (hash(day) % 3 || playing.length < 3);
  let poll = null, author = null;
  if (asMatch) {
    const options = [{ id: 'home', label: match.teams[0] }, { id: 'draw', label: 'Draw' }, { id: 'away', label: match.teams[1] }];
    poll = { kind: 'match', matchId: match.id, q: match.teams.join(' vs ') + ': who wins it?', options, closes: new Date(match.kickoff).toISOString(), votes: {} };
    for (const k of room.members) { const own = match.backers.find(b => b.key === k), v = own ? own.option : followVote(social, k, match.backers, options); if (v) poll.votes[k] = v; }
    author = match.backers[0].key;
  } else if (playing.length >= 3) {
    const options = playing.map(k => ({ id: k, label: name(k) }));
    poll = { kind: 'money', from: new Date(now).toISOString(), q: 'Who makes the most money by this time tomorrow?', options, closes: new Date(now + 3 * HOUR).toISOString(), until: new Date(now + DAY).toISOString(), votes: {} };
    for (const k of room.members) { const v = playing.includes(k) ? k : followVote(social, k, playing.map(p => ({ key: p, option: p })), options); if (v) poll.votes[k] = v; }
    author = room.members.find(k => !playing.includes(k)) || playing[0];
  }
  if (!poll) return null;
  const made = { id: 'poll:' + day, room: room.id, who: author, at: new Date(now).toISOString(), text: poll.q, poll };
  if (social.live.some(m => m.id === made.id)) return null;
  social.live.push(made);
  return made;
}

/** Close polls whose answer is known and say who was right. */
export function settlePolls(state, now = Date.now()) {
  const social = chatState(state), closed = [];
  for (const m of social.live.filter(x => x.poll && !x.poll.answer && Date.parse(x.poll.closes) <= now)) {
    const p = m.poll;
    if (p.kind === 'match') {
      const score = state.tickets.flatMap(t => t.selections).find(s => s.matchId === p.matchId && /^\s*\d+\s*[–-]\s*\d+/.test(s.result || ''))?.result;
      if (!score) { if (Date.parse(p.closes) < now - 4 * DAY) p.answer = 'none'; continue; }
      const [h, a] = score.split(/[–-]/).map(x => parseInt(x, 10));
      p.answer = h > a ? 'home' : h < a ? 'away' : 'draw'; p.score = score;
    } else {
      if (Date.parse(p.until) > now) continue;
      const net = p.options.map(o => ({ id: o.id, v: state.tickets.filter(t => t.source === 'ai' && t.strategy === o.id && ['won', 'lost'].includes(t.status) && settledAt(t) > Date.parse(p.from) && settledAt(t) <= Date.parse(p.until)).reduce((s, t) => s + ticketProfit(t), 0) })).sort((a, b) => b.v - a.v);
      p.answer = net[0].v > (net[1]?.v ?? -Infinity) ? net[0].id : 'none';
      p.score = p.answer === 'none' ? null : money(net[0].v);
    }
    if (p.answer === 'none') continue;
    const right = Object.entries(p.votes).filter(([, v]) => v === p.answer).map(([k]) => k), label = p.options.find(o => o.id === p.answer).label;
    const ais = right.filter(k => k !== 'you');
    const text = 'Poll closed: ' + label + (p.score ? ' (' + p.score + ')' : '') + '. ' + (ais.length ? ais.length + ' of us got it right' + (ais.length <= 4 ? ': ' + ais.map(name).join(', ') : '') + '.' : 'None of us got it right. Moving on.')
      + (!p.votes.you ? '' : right.includes('you') ? (ais.length ? ' So did you, boss.' : ' Except you, boss.') : ais.length ? ' You did not, boss.' : ' Same for you, boss.');
    social.live.push({ id: m.id + ':end', room: m.room, who: m.who, at: new Date(now).toISOString(), text, reply: m.id });
    closed.push(m);
  }
  return closed;
}

/**
 * A group without a picture, or with last month's, votes for one: everybody has a taste, and follows the AI it likes most
 * now and then. The change is a line in the group, as in any messenger.
 */
export function choosePictures(state, now = Date.now()) {
  const social = chatState(state), month = new Date(now).toISOString().slice(0, 7);
  social.pictures ||= {};
  for (const room of rooms(state)) {
    const had = social.pictures[room.id], options = picturesFor(room.id);
    if (!options.length || !room.members.length || had?.month === month) continue;
    const taste = k => pick(options, k + room.id + month);
    const votes = room.members.map(k => {
      const friend = room.members.filter(o => o !== k).sort((a, b) => relation(social, k, b) - relation(social, k, a))[0];
      return { key: k, id: friend && relation(social, k, friend) >= 3 ? taste(friend) : taste(k) };
    });
    const count = id => votes.filter(v => v.id === id).length;
    const id = [...options].sort((a, b) => count(b) - count(a) || options.indexOf(a) - options.indexOf(b))[0];
    social.pictures[room.id] = { id, month, at: had?.id === id ? had.at : new Date(now).toISOString(), votes: count(id), of: votes.length };
    if (had?.id === id) continue;   // the vote kept the picture: nothing to tell
    const who = votes.find(v => v.id === id).key;
    social.live.push({ id: 'picture:' + room.id + ':' + month, room: room.id, who, at: new Date(now).toISOString(), event: true, text: 'changed the group picture to ' + GROUP_PICTURES[id].name, by: 'rules' });
  }
}

/** Every engine pass: polls, reactions to a new evening chat, answers to the owner, and (with `talk`) a conversation of their own. */
export async function chatTick(state, { now = Date.now(), usage, ask, talk = false } = {}) {
  const social = chatState(state), day = new Date(now).toISOString().slice(0, 10);
  settlePolls(state, now);
  postCouncil(state, social);
  choosePictures(state, now);
  const evening = social.day === day && social.reactedDay !== day;
  if (evening) {   // the evening chats were just written
    social.reactedDay = day;
    reactToChats(state, social.chats.filter(c => c.day === day));
    makePoll(state, now);
  }
  const answered = await answerOwner(state, { now, usage, ask });
  if (talk && ask && !evening) try {
    const lines = await talkTick(state, ask, { now, usage });
    for (const l of lines) reactToLine(social, l.id, l.who, membersOf(state, l.room));
    if (lines.length) log.info('Chat: ' + lines.length + ' messages between AIs in ' + lines[0].room + ' (' + lines[0].by + ')');
  } catch (error) { log.warn('Chat: the AIs could not talk: ' + error.message); }
  trim(social);
  return answered;
}

/** What the chat page needs besides the evening chats. */
export function chatPublic(state) {
  const social = state.social || {};
  return { live: social.live || [], reacts: social.reacts || {}, rooms: openRooms(state).map(({ id, title, note, members, icon, empty, record, away }) => ({ id, title, note, members, icon, empty, record, away, picture: social.pictures?.[id] })), maxText: CHAT.maxText };
}
