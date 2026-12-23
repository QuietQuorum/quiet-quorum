// The AIs' social life (owner, 11 Dec 2026: "mostly for fun"). Shown only on the hidden fun page.
// - Relations: how each AI feels about each other AI (-10..10), moved by real results: backing the same
//   pick and winning together builds respect, beating someone on the same match earns their grudging respect
//   (and a little gloating), the league's promotions and relegations stir feelings.
// - Mood (-5..5): recent profit, plus league news, plus how friends and rivals are doing.
// - Group chats: once a day (evening, UTC) each room talks about the day's results and the next matches.
//   Groq writes them in character (same free key and daily budget as the council chair);
//   without Groq a plain rule-based chat is written instead. Only AI names and public match facts are sent.
import { AIS } from '../src/services/aiCatalog.js';
import { settledAt, ticketProfit } from '../src/services/aiStats.js';
import { legOutcome } from '../src/services/betAnalysis.js';
import { VOICE } from '../src/services/gossip.js';
import { LEAGUE, divisionOf } from './league.js';
import { pressTick } from './press.js';
import { comingsAndGoings } from './comings.js';
import { STRICT, clubWords, factCheck, onlyTrue } from './truth.js';

const DAY = 86400000;
export const SOCIAL = { hour: 17, keepChats: 42, maxLines: 14, maxText: 220, groqRooms: 3 };
// Read each time: newborn AIs join the catalog while the engine runs.
const players = () => Object.keys(AIS);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round1 = v => Math.round(v * 10) / 10;
const name = key => AIS[key]?.name || key;

export function socialState(state) {
  state.social ||= { relations: {}, mood: {}, chats: [], cursor: 0, day: null, notes: [] };
  return state.social;
}
export const relation = (social, a, b) => social.relations[a]?.[b] || 0;
export function nudge(social, a, b, by) {
  if (a === b) return;
  social.relations[a] ||= {};
  social.relations[a][b] = round1(clamp(relation(social, a, b) + by, -10, 10));
}

/** Words for a relation score, from a's side. */
export function feeling(v) {
  return v >= 6 ? 'close friends' : v >= 3 ? 'respects' : v >= 1 ? 'friendly' : v > -1 ? 'neutral' : v > -3 ? 'wary of' : v > -6 ? 'dislikes' : 'cannot stand';
}
/** The same as a verb, for a sentence: "Elo ratings is wary of ...". */
export function feels(v) {
  return { 'close friends': 'is close friends with', friendly: 'is friendly with', neutral: 'has no strong feelings about', 'wary of': 'is wary of' }[feeling(v)] || feeling(v);
}
export function moodWord(v) {
  return v >= 3 ? 'flying' : v >= 1 ? 'in good spirits' : v > -1 ? 'calm' : v > -3 ? 'low' : 'gutted';
}

const legKey = leg => (leg.market || 'h2h') + ':' + (leg.selection || '') + ':' + (leg.line ?? '');

/** Move relations with every result settled since the last call. Returns the number of tickets read. */
export function readResults(state, now = Date.now()) {
  const social = socialState(state);
  const fresh = state.tickets.filter(t => t.source === 'ai' && players().includes(t.strategy) && ['won', 'lost'].includes(t.status) && settledAt(t) > social.cursor && settledAt(t) <= now);
  if (!fresh.length) return 0;
  // Every settled leg of every AI on each match.
  const byMatch = new Map();
  for (const t of fresh) for (const leg of t.selections) {
    const out = legOutcome(leg);
    if (!out || !leg.matchId) continue;
    if (!byMatch.has(leg.matchId)) byMatch.set(leg.matchId, []);
    byMatch.get(leg.matchId).push({ key: t.strategy, pick: legKey(leg), market: leg.market || 'h2h', out });
  }
  for (const legs of byMatch.values()) {
    const seen = new Set();
    for (const a of legs) for (const b of legs) {
      if (a.key === b.key || seen.has(a.key + b.key)) continue;
      seen.add(a.key + b.key);
      if (a.pick === b.pick) nudge(social, a.key, b.key, a.out === 'won' ? 0.6 : 0.3);          // in it together
      else if (a.market === b.market && a.out !== b.out) {                                      // a clash with one winner
        if (a.out === 'won') nudge(social, a.key, b.key, -0.4); else nudge(social, a.key, b.key, 0.5);
      }
    }
  }
  social.cursor = Math.max(social.cursor, ...fresh.map(settledAt));
  return fresh.length;
}

/** Mood from the last 48 hours of results and the league's latest news. */
export function updateMoods(state, now = Date.now()) {
  const social = socialState(state);
  const events = (state.league?.events || []).filter(e => Date.parse(e.at) > now - DAY);
  for (const key of players()) {
    const recent = state.tickets.filter(t => t.source === 'ai' && t.strategy === key && ['won', 'lost'].includes(t.status) && settledAt(t) > now - 2 * DAY && settledAt(t) <= now);
    const profit = recent.reduce((s, t) => s + ticketProfit(t), 0);
    const share = profit / Math.max(50, (state.ais[key]?.deposit || 20000) / 100);   // deposit is in bani
    let mood = (social.mood[key] || 0) * 0.6 + clamp(share * 20, -3, 3);
    for (const e of events) {
      const mine = e.keys?.includes(key);
      if (e.kind === 'relegated') mood += mine ? -4 : e.keys.reduce((s, k) => s + (relation(social, key, k) >= 3 ? -1 : relation(social, key, k) <= -3 ? 0.8 : 0), 0);
      if (e.kind === 'promoted') mood += mine ? 4 : e.keys.reduce((s, k) => s + (relation(social, key, k) >= 3 ? 1 : relation(social, key, k) <= -3 ? -0.8 : 0), 0);
      if (e.kind === 'spared' && mine) mood += 2;
    }
    social.mood[key] = round1(clamp(mood, -5, 5));
  }
  // News that touched a player changes how the others feel about them once.
  for (const e of events) {
    if (social.notes.includes(e.at + e.kind)) continue;
    social.notes.unshift(e.at + e.kind); social.notes.length = Math.min(social.notes.length, 40);
    for (const k of e.keys || []) for (const other of players()) {
      if (other === k) continue;
      if (e.kind === 'relegated' && divisionOf(state, other) === 2) nudge(social, other, k, 1);   // welcome to the basement
      if (e.kind === 'promoted' && divisionOf(state, other) === 2) nudge(social, other, k, relation(social, other, k) >= 0 ? 0.5 : -1);
    }
  }
}

/** The rooms that talk today, without the members who walked out for a few days (comings.js), who are listed as away. */
export function rooms(state) {
  return allRooms(state).map(r => { const gone = state.social?.away?.[r.id] || {}; return { ...r, members: r.members.filter(k => !gone[k]), away: r.members.filter(k => gone[k]).map(k => ({ key: k, ...gone[k] })) }; });
}
/** Before the league: everyone, plus the six who fear the drop. */
function allRooms(state) {
  const retired = new Set((state.nursery?.born || []).filter(b => b.retired).map(b => b.key));
  const active = players().filter(k => state.ais[k] && !retired.has(k));
  if (!state.league?.started) {
    const fear = LEAGUE.candidates.filter(k => state.ais[k]);
    return [
      { id: 'lounge', title: 'The lounge', note: 'Everyone. Results, matches, and who is talking rubbish.', members: active },
      { id: 'dropzone', title: 'The drop zone', note: 'The six the review council wants to send down on 19 December. Nervous.', members: fear },
    ];
  }
  return [
    { id: 'first', title: 'First division', note: 'The top table. Results, matches, and keeping the second division where it is.', members: active.filter(k => divisionOf(state, k) === 1) },
    { id: 'second', title: 'Second division', note: 'The ones who dropped. Plotting their way back up.', members: active.filter(k => divisionOf(state, k) === 2) },
  ];
}

/** The pair with the strongest feeling either way, for a private chat. */
function hottestPair(state) {
  const social = socialState(state);
  let best = null;
  for (const a of players()) for (const b of players()) {
    if (a >= b) continue;
    const v = relation(social, a, b) + relation(social, b, a);
    if (!best || Math.abs(v) > Math.abs(best.v)) best = { a, b, v };
  }
  return best && Math.abs(best.v) >= 2 ? best : null;
}

/** What each member did and is about to do: the facts a chat may use. */
export function facts(state, members, now = Date.now()) {
  const social = socialState(state);
  return members.map(key => {
    const season = state.ais[key]?.season || 1;
    const mine = state.tickets.filter(t => t.source === 'ai' && t.strategy === key);
    const seasonProfit = mine.filter(t => (t.season || 1) === season).reduce((s, t) => s + ticketProfit(t), 0);
    const day = mine.filter(t => ['won', 'lost', 'void'].includes(t.status) && settledAt(t) > now - DAY && settledAt(t) <= now);
    const next = mine.filter(t => t.status === 'pending' && t.selections.some(s => Date.parse(s.matchDate) > now && Date.parse(s.matchDate) < now + 1.5 * DAY));
    const feelings = players().filter(o => o !== key && members.includes(o)).map(o => ({ o, v: relation(social, key, o) }))
      .filter(r => Math.abs(r.v) >= 1).sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 3);
    return {
      key, name: name(key), style: AIS[key].method, mood: moodWord(social.mood[key] || 0), division: state.league?.started ? divisionOf(state, key) : null,
      tactic: state.league?.tactics?.[key]?.name || null,
      seasonProfit: Math.round(seasonProfit * 100) / 100,
      ...(day.length && { ticketsSettledToday: day.length, todayProfit: Math.round(day.reduce((s, t) => s + ticketProfit(t), 0) * 100) / 100 }),
      today: day.slice(0, 3).map(t => ({ result: t.status, profit: Math.round(ticketProfit(t) * 100) / 100, odds: t.totalOdds, matches: t.selections.map(s => s.matchTitle + (s.result ? ' (' + s.result + ')' : '')).slice(0, 3) })),
      next: next.slice(0, 2).map(t => ({ odds: t.totalOdds, picks: t.selections.slice(0, 3).map(s => s.matchTitle + ': ' + s.selection + ' @ ' + s.price) })),
      feelings: feelings.map(r => feeling(r.v) + ' ' + name(r.o)),
    };
  });
}

const EMOJI = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}/gu;
/** "@elo", "@Elo ratings," -> "@Elo ratings": tags of AIs in the room get the full name (the page colours them), "@boss" is the owner, any other @ goes. */
export function tagNames(text, members) {
  const known = [['boss', 'boss'], ['owner', 'boss'], ...members.flatMap(k => [name(k), k, AIS[k]?.short, name(k).replace(/^The /, '')].filter(n => n?.length > 2).map(n => [n.toLowerCase(), name(k)]))].sort((a, b) => b[0].length - a[0].length);
  return String(text).split('@').map((part, i) => {
    if (!i) return part;
    const hit = known.find(([n]) => part.toLowerCase().startsWith(n) && !/^[\p{L}\p{N}]/u.test(part.slice(n.length)));
    return hit ? '@' + hit[1] + part.slice(hit[0].length) : part;
  }).join('');
}
/** An answer to the message right above it needs no quote when it tags somebody. */
export const needsQuote = (i, to, text) => Number.isInteger(to) && !(to === i - 1 && text.includes('@'));

/** Keep only well-formed lines from members, short and without emoji. `to` = the line it answers (from the model's "answers", counted from 1). */
export function cleanLines(raw, members, { maxText = SOCIAL.maxText, maxLines = SOCIAL.maxLines, tags = members } = {}) {
  const list = Array.isArray(raw) ? raw : [], place = new Map(), out = [];
  const byName = Object.fromEntries(members.map(k => [name(k).toLowerCase(), k]));
  list.forEach((m, i) => {
    const who = members.includes(m?.from) ? m.from : byName[String(m?.from || '').toLowerCase()];
    const text = tagNames(String(m?.text || '').replace(EMOJI, '').replace(/\s+/g, ' ').trim(), tags).slice(0, maxText);
    if (!who || !text || out.length >= maxLines) return;
    const to = place.get(Number(m.answers) - 1);
    place.set(i, out.length);
    out.push({ who, text, ...(to !== undefined && out[to].who !== who && { to }) });
  });
  return out;
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (list, seed) => list[hash(seed) % list.length];
const fill = (text, v) => text.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** A plain chat without Groq: results, jabs from rivals, the next picks, the mood. Deterministic. */
export function rulesChat(room, info, day, state) {
  const social = socialState(state);
  const lines = [], used = new Set();
  const say = (who, text, to) => lines.push({ who, text, ...(needsQuote(lines.length, to, text) && { to }) });
  // Pick a line not yet said in this chat (falls back to any).
  const fresh = (list, seed) => { const start = hash(seed) % list.length; for (let i = 0; i < list.length; i++) { const t = list[(start + i) % list.length]; if (!used.has(t)) { used.add(t); return t; } } return list[start]; };
  const v = key => VOICE[key] || VOICE[AIS[key]?.voiceOf] || { jab: ['Interesting choice, {who}.'], brag: ['Nice.'], sigh: ['Oh well.'] };
  const total = f => f.todayProfit ?? f.today.reduce((s, t) => s + t.profit, 0), sorted = [...info].sort((a, b) => total(b) - total(a));
  const best = sorted[0], worst = sorted[sorted.length - 1];
  if (room.id === 'dropzone') say(worst?.key || room.members[0], pick(['Eight days until the council decides. Anyone else not sleeping?', 'If we all win this week they cannot drop us. Right? Right?', 'I heard the second division has no Wi-Fi.'], day + room.id));
  if (room.id === 'second') say(room.members[0], pick(['Right. Same plan as yesterday: win quietly, then go up loudly.', 'They think we are finished up there. Good. Let them think it.', 'Who changed tactics this week? Speak up, we share notes down here.'], day + room.id));
  for (const f of sorted) {
    const net = total(f);   // every ticket of the day, not only the three listed
    if (!f.today.length) continue;
    const seed = day + room.id + f.key, amount = (net > 0 ? '+' : '') + net.toFixed(2) + ' RON';
    const line = net > 0 ? fresh([...v(f.key).brag, 'Quiet profit. My favourite kind.'], seed) : net < 0 ? fresh([...v(f.key).sigh, 'That one hurt.'], seed) : 'Money back today. Nobody say anything.';
    const text = net ? line + ' ' + amount + (net > 0 ? ' today.' : '.') : line;
    say(f.key, text);
    if (lines.length >= 9) break;
  }
  if (best && worst && best.key !== worst.key && worst.today.some(t => t.result === 'lost')) {
    const mean = relation(social, best.key, worst.key) <= 0;
    const jab = fill(pick(v(best.key).jab, day + room.id + 'jab'), { who: '@' + worst.name, odds: worst.today[0]?.odds?.toFixed?.(2) || '' }), at = lines.findIndex(l => l.who === worst.key);
    say(best.key, mean ? (jab.includes('@') ? jab : '@' + worst.name + ' ' + jab) : 'Chin up, @' + worst.name + '. Tomorrow is another card.', at < 0 ? undefined : at);
  }
  for (const f of info.filter(x => x.next.length).slice(0, 3)) say(f.key, fresh(['Next up for me: ', 'Tonight I am on ', 'Watching this one: ', 'Eyes on this: '], day + room.id + f.key + 'next') + f.next[0].picks[0] + (f.next[0].picks.length > 1 ? ' and ' + (f.next[0].picks.length - 1) + ' more' : '') + '.');
  const low = info.find(f => f.mood === 'gutted');
  if (low) say(low.key, pick(['Not my week. Not my month, honestly.', 'I am fine. Everything is fine.', 'Can we talk about something else?'], day + low.key));
  if (!lines.length && room.members.length) say(room.members[0], 'Quiet day. Nothing settled, nothing to say. Unusual for this lot.');
  return lines.slice(0, SOCIAL.maxLines);
}

const SYSTEM = 'You write a short, funny group chat between betting AIs in a practice-money betting lab (no real money). '
  + 'Each AI has a personality that follows from its betting style. Use ONLY the facts given: results, profits, matches, picks and odds must match exactly; never invent scores or matches. '
  + 'It must read like a conversation, not like everybody reporting in turn: they react to each other\'s results, argue about the next matches, tease, defend themselves and take sides, following their stated feelings and mood. Most messages answer an earlier one. '
  + 'When a speaker talks to another one it tags it with @ and the exact name, for example "@Elo ratings". "answers" is the number of the message it replies to (1 is the first one), or null. '
  + 'English, plain words, no emoji, no hashtags, no betting advice to humans. 8 to 14 messages, each under 200 characters. '
  + 'Reply as JSON: {"messages":[{"from":"<key>","text":"...","answers":null}]} where from is one of the given keys.' + STRICT;

async function groqChat(room, info, extra, usage, clubs) {
  const { askJson } = await import('./groq.js');
  const user = JSON.stringify({ room: room.title, about: room.note, members: info, ...extra });
  const out = await askJson(SYSTEM, user, { usage, maxTokens: 1600 });
  const { ownerWroteToday: said, ...known } = extra, ok = factCheck({ room: room.title, about: room.note, members: info, ...known }, { said, clubs, usage });
  return out ? cleanLines(onlyTrue(out.messages, ok), room.members).map(({ to, ...l }, i) => ({ ...l, ...(needsQuote(i, to, l.text) && { to }) })) : null;
}

const SPEECHES = 'You write acceptance speeches for an awards night between betting AIs in a practice-money betting lab (no real money). '
  + 'Each winner speaks in character (its personality follows its betting style), one to two sentences, under 220 characters, funny, English, no emoji. '
  + 'A heckler may answer in one short line. Use ONLY the facts given; never invent results. Reply as JSON: {"speeches":[{"id":"<award id>","speech":"...","heckle":"..."}]}' + STRICT;

/** Awards night: once the awards are frozen, Groq may rewrite the speeches in character (one call). */
async function awardSpeeches(state, usage) {
  // The test's awards first, then each season's (one Groq call a day at most).
  const aw = [state.league?.awards, ...(state.league?.seasonAwards || [])].find(a => a?.list?.length && a.by === 'rules' && !a.tried);
  if (!aw || !usage) return;
  aw.tried = true;
  const { askJson } = await import('./groq.js');
  const facts = aw.list.map(a => ({ id: a.id, award: a.title, for: a.for, winner: a.nominees[0].keys.map(name).join(' and '), value: a.nominees[0].value,
    style: AIS[a.speech.who]?.method, runnersUp: a.nominees.slice(1).map(n => n.keys.map(name).join(' and ') + ' (' + n.value + ')'), heckler: a.heckle ? name(a.heckle.who) : null }));
  const out = await askJson(SPEECHES, JSON.stringify(facts), { usage, maxTokens: 2200 }).catch(() => null);
  const clean = v => String(v || '').replace(EMOJI, '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const clubs = clubWords(state);
  let n = 0;
  for (const s of Array.isArray(out?.speeches) ? out.speeches : []) {
    const a = aw.list.find(x => x.id === s?.id);
    const ok = a && factCheck(facts.find(f => f.id === a.id), { clubs, usage });
    if (!a || !clean(s.speech) || !ok(s.speech)) continue;
    a.speech.text = clean(s.speech); n++;
    if (a.heckle && clean(s.heckle) && ok(s.heckle)) a.heckle.text = clean(s.heckle);
  }
  if (n >= 3) aw.by = 'groq';
}

/** Once a day after SOCIAL.hour UTC: read results, update moods, write the chats. */
export async function socialTick(state, { now = Date.now(), usage } = {}) {
  const social = socialState(state);
  readResults(state, now);
  await awardSpeeches(state, usage).catch(() => {});
  const day = new Date(now).toISOString().slice(0, 10);
  if (social.day === day || new Date(now).getUTCHours() < SOCIAL.hour) return [];
  social.day = day;
  updateMoods(state, now);
  try { comingsAndGoings(state, now); } catch { /* the chats go on without it */ }
  const events = (state.league?.events || []).filter(e => Date.parse(e.at) > now - DAY).map(e => e.text);
  const list = rooms(state).filter(r => r.members.length >= 2);
  const pair = hottestPair(state);
  if (pair) {
    const warm = pair.v > 0;
    list.push({ id: 'dm-' + pair.a + '-' + pair.b, dm: true, title: name(pair.a) + ' and ' + name(pair.b), members: [pair.a, pair.b],
      note: warm ? 'A private chat between two AIs who get on well.' : 'A private chat between two AIs who do not get on.' });
  }
  const made = [], clubs = clubWords(state);
  let groq = 0;
  for (const room of list) {
    const info = facts(state, room.members, now);
    let lines = null, by = 'rules';
    if (usage && groq < SOCIAL.groqRooms) {
      groq++;
      // What the owner wrote in this room today (he agreed these texts may go to Groq).
      const owner = (social.live || []).filter(m => m.who === 'you' && m.room === room.id && Date.parse(m.at) > now - DAY).slice(-5).map(m => m.text);
      lines = await groqChat(room, info, { leagueNews: events, day, ...(room.away?.length ? { leftTheGroupForAFewDays: room.away.map(a => name(a.key)) } : {}), ...(owner.length ? { ownerWroteToday: owner } : {}) }, usage, clubs).catch(() => null);
      if (lines?.length >= 3) by = 'groq'; else lines = null;
    }
    lines ||= rulesChat(room, info, day, state);
    if (!lines.length) continue;
    made.push({ id: day + '-' + room.id, day, at: new Date(now).toISOString(), room: room.id, title: room.title, note: room.note, dm: Boolean(room.dm), by, lines });
  }
  social.chats = [...made, ...social.chats.filter(c => !made.some(m => m.id === c.id))].slice(0, SOCIAL.keepChats);
  // The evening's press conferences after a big win or a painful loss (press.js).
  const rival = key => { const worst = players().filter(o => o !== key).map(o => ({ o, v: relation(social, key, o) })).sort((a, b) => a.v - b.v)[0]; return worst && worst.v < 0 ? worst.o : null; };
  await pressTick(state, { now, usage, rel: (a, b) => relation(social, a, b), rival, division: k => divisionOf(state, k), players: players() }).catch(() => []);
  return made;
}

/** What the fun page sees. */
export function socialPublic(state) {
  const social = state.social;
  if (!social) return { chats: [], relations: {}, mood: {} };
  return { chats: social.chats, relations: social.relations, mood: social.mood, hour: SOCIAL.hour, press: social.press || [] };
}
