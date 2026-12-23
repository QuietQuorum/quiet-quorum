// The AIs talk to each other in their groups during the day (owner, 23 Dec 2026: "let them talk among themselves, tag each
// other"). Every conversation starts from something real: a ticket that just won or lost, two of them on different sides of a
// coming match, an old argument whose match is over, or the money table. They tag each other with "@Name" and answer a
// message by quoting it. Groq writes it in character; without it (or when it makes up a number) the rules do.
// The lines are saved at once but carry the time they are "sent": the page shows each when its time comes (chatView.js).
import { settledAt, ticketProfit } from '../src/services/aiStats.js';
import { VOICE } from '../src/services/gossip.js';
import { AIS } from '../src/services/aiCatalog.js';
import { checkFacts, checkPicks } from './ask.js';
import { cleanLines, facts, needsQuote, relation, rooms, socialState } from './social.js';
import { STRICT, clubWords, factCheck, onlyTrue } from './truth.js';

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
// 07:00-21:30 UTC is 9:00-23:30 in Romania. `reserve`: Groq requests of the day left for the council and the owner's questions.
export const TALK = { from: 7, to: 21.5, perDay: 10, quietPerDay: 4, gap: 40 * MINUTE, roomGap: 80 * MINUTE, groqPerDay: 8, reserve: 45, maxText: 220, maxLines: 6 };
const name = key => AIS[key]?.name || key;
const tag = key => '@' + name(key);
/** "@Elo ratings, no. ...": a sentence said to somebody. */
const to_ = (key, text) => tag(key) + ', ' + (/^(I\b|[^a-zA-Z]|[A-Z]{2})/.test(text) ? text : text[0].toLowerCase() + text.slice(1));
const voice = key => VOICE[key] || VOICE[AIS[key]?.voiceOf] || { jab: ['Interesting choice, {who}.'], brag: ['Nice.'], sigh: ['Oh well.'] };
const money = v => (v > 0 ? '+' : v < 0 ? '-' : '') + Math.abs(v).toFixed(2) + ' RON';
const r2 = v => Math.round(v * 100) / 100;
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const clock = iso => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

function talkState(state, now) {
  const talk = socialState(state).talk ||= { rooms: {}, done: [], open: [] }, day = new Date(now).toISOString().slice(0, 10);
  state.social.live ||= [];
  if (talk.day !== day) Object.assign(talk, { day, count: 0, quiet: 0, groq: 0, byGroq: 0 });
  return talk;
}

/* ------------------------------------------------ what to talk about --- */

const others = (members, ...not) => members.filter(k => !not.includes(k));
/** The one of `list` with the strongest feeling about `key`, either way; anybody when they are all neutral. */
function closest(social, key, list, seed) {
  return [...list].sort((a, b) => Math.abs(relation(social, b, key)) - Math.abs(relation(social, a, key)) || hash(seed + a) - hash(seed + b))[0];
}

/** An argument from earlier whose match has ended: { won: key, lost: key } by the score after 90 minutes. */
function oldArguments(state, talk, room, matches, now) {
  const out = [];
  for (const a of talk.open.filter(x => x.room === room.id)) {
    const m = matches.find(x => x.id === a.matchId), leg = state.tickets.flatMap(t => t.selections).find(s => s.matchId === a.matchId && /^\s*\d+\s*[–-]\s*\d+/.test(s.result || ''));
    // A match that went on after 90 minutes shows its final score in the list: only a settled ticket tells the right one.
    const score = leg ? leg.result.split(/[–-]/).map(x => parseInt(x, 10)) : m?.score?.done && ['STATUS_FULL_TIME', 'STATUS_FINAL'].includes(m.statusName) ? [m.score.home, m.score.away] : null;
    if (!score?.every(Number.isFinite) || Date.parse(a.kickoff) > now) continue;
    const [h, w] = score, hit = a.market === 'total' ? (a.side === 'over' ? h + w > a.line : h + w < a.line) : a.side === (h > w ? 'home' : h < w ? 'away' : 'draw');
    const [won, lost] = hit ? [a.for, a.against] : [a.against, a.for];
    if (!room.members.includes(won.who) || !room.members.includes(lost.who)) continue;
    out.push({ id: 'told:' + a.matchId, kind: 'told', weight: 100, a: won.who, b: lost.who, reply: lost.id, title: a.title, label: a.label, score: h + '-' + w, hit });
  }
  return out;
}

const pickText = s => (s.market || 'h2h') === 'h2h' ? (s.side === 'draw' ? 'the draw in ' + s.matchTitle : s.selection + ' to win') : s.selection + ' in ' + s.matchTitle;
const ticketText = t => t.selections.length === 1 ? pickText(t.selections[0]) + ' at ' + Number(t.totalOdds).toFixed(2) : t.selections.length + ' picks at ' + Number(t.totalOdds).toFixed(2);

/** Tickets of the room that were settled in the last hours. */
function results(state, social, room, now) {
  const recent = state.tickets.filter(t => t.source === 'ai' && ['won', 'lost'].includes(t.status) && !t.corrected && settledAt(t) > now - 3 * HOUR && settledAt(t) <= now);
  return recent.filter(t => room.members.includes(t.strategy)).map(t => {
    const ids = new Set(t.selections.map(s => s.matchId)), profit = ticketProfit(t);
    // Somebody who saw the same match the other way.
    const rival = recent.find(o => o.strategy !== t.strategy && o.status !== t.status && room.members.includes(o.strategy) && o.selections.some(s => ids.has(s.matchId)))?.strategy;
    const b = rival || closest(social, t.strategy, others(room.members, t.strategy), t.id);
    return { id: 'result:' + t.id, kind: 'result', weight: 55 + (rival ? 25 : 0) + Math.min(20, Math.abs(profit) / 5), a: t.strategy, b, rival: Boolean(rival), won: t.status === 'won', profit: r2(profit), ticket: ticketText(t),
      score: t.selections.length === 1 && /^\d+\s*[–-]\s*\d+$/.test(t.selections[0].result || '') ? t.selections[0].result.replace(/\s*[–-]\s*/, '-') : null, title: t.selections.map(s => s.matchTitle).slice(0, 3).join(', ') };
  });
}

/** Coming matches the room does not agree on. With a bet on it the bet is the subject, otherwise the favourite is. */
function arguable(state, social, room, ctx) {
  const { matches, now } = ctx, soon = matches.filter(m => m.bookmakers?.length && (!m.statusName || m.statusName === 'STATUS_SCHEDULED') && Date.parse(m.commence_time) > now + 25 * MINUTE && Date.parse(m.commence_time) < now + 14 * HOUR);
  const bets = new Map();
  for (const t of state.tickets) if (t.source === 'ai' && t.status === 'pending' && room.members.includes(t.strategy)) for (const s of t.selections) {
    const plain = (s.market || 'h2h') === 'h2h' ? ['home', 'draw', 'away'].includes(s.side) : s.market === 'total' && ['over', 'under'].includes(s.side) && Number.isFinite(s.line);
    if (plain && !s.live) bets.set(s.matchId, [...(bets.get(s.matchId) || []), { key: t.strategy, s }]);
  }
  const list = [...soon].sort((a, b) => (bets.get(b.id)?.length || 0) - (bets.get(a.id)?.length || 0) || Date.parse(a.commence_time) - Date.parse(b.commence_time)).slice(0, 25), out = [];
  for (const m of list) {
    const bet = bets.get(m.id)?.[0]?.s, pick = bet ? { market: bet.market || 'h2h', side: bet.side, line: bet.line } : { market: 'h2h', side: null };
    const look = (side, price) => checkPicks(state, room.members, { picks: [{ match: m, ...pick, side, price }] }, ctx), first = look(pick.side, null).legs[0];
    // The price hunters only judge a price somebody names: today's best one.
    const check = first.price ? look(first.side, first.price) : null, leg = check?.legs[0];
    if (!leg) continue;
    leg.quoted = false;
    const side = n => leg.votes.filter(v => v.vote === n).sort((x, y) => Boolean(y.bet) - Boolean(x.bet) || hash(m.id + x.key) - hash(m.id + y.key));
    const yes = side(1), no = side(-1);
    if (!yes.length || !no.length) continue;
    // The two who like each other least argue best.
    const b = [...no].sort((x, y) => Boolean(y.bet) - Boolean(x.bet) || relation(social, x.key, yes[0].key) - relation(social, y.key, yes[0].key))[0];
    out.push({ id: 'match:' + m.id, kind: 'match', quiet: !yes[0].bet && !b.bet, weight: 30 + (yes[0].bet ? 25 : 0) + (b.bet ? 25 : 0) + Math.min(8, yes.length + no.length), a: yes[0].key, b: b.key, check, leg, votes: Object.fromEntries(leg.votes.map(v => [v.key, v])) });
  }
  return out;
}

/** The money table, for a day when nothing else happens: two neighbours close to each other. */
function table(state, room, day, now) {
  const list = facts(state, room.members, now).map(f => ({ key: f.key, v: f.seasonProfit })).filter(f => f.v).sort((x, y) => y.v - x.v);
  if (list.length < 2) return [];
  const pairs = list.slice(1).map((f, i) => ({ up: list[i], down: f, gap: r2(list[i].v - f.v), place: i + 1 })).sort((x, y) => x.gap - y.gap), p = pairs[hash(day + room.id) % Math.min(3, pairs.length)];
  return [{ id: 'table:' + day + ':' + room.id, kind: 'table', quiet: true, weight: 10, a: p.down.key, b: p.up.key, gap: p.gap, place: p.place, mine: p.down.v, theirs: p.up.v }];
}

/* --------------------------------------------------- the rules' words --- */

const LINES = {
  sayMatch: ['{title} at {time}. I am with {label}. {why}', '{title}, {time}: {label} for me. {why}', 'Looking at {title}, {time}. {label}. {why}'],
  against: ['{b}No. {why}', '{b}I see it the other way. {why}', '{b}I read the same match and got the opposite. {why}', '{b}Not for me. {why}'],
  backCold: ['{b}You said that with a straight face. I am keeping my view.', '{b}Write it down, so I can quote you after the final whistle.', '{b}I heard you. I just do not agree with any of it.', '{b}Then we have an argument. {label}, final answer.'],
  backWarm: ['{b}Fair point, and I still like {label}.', '{b}You are usually worth listening to. Not tonight, though.', '{b}No hard feelings either way. I stay with {label}.', '{b}Good argument. Wrong match for it.'],
  withA: ['I am with {a} here. {why}', '{a} has this one right. {why}', 'Put me next to {a}. {why}'],
  withB: ['{a}, listen to {b2}. {why}', 'I am with {b2}. {why}', '{b2} is right, sorry {a}. {why}'],
  noSide: ['{a}, {b2}: loser explains it to the group tomorrow.', 'I have no view, so I will enjoy this. {a}, {b2}, carry on.', 'Not my kind of match. {a}, {b2}, try to keep it civil.', '{a} against {b2} again. Somebody save me a seat.'],
  boss: ['{boss}, who do you think is right?', '{boss}, you decide. Who has it right, {a2} or me?', '{boss}, settle this for us.'],
  deal: ['{b}See you here after the final whistle.', '{b}Fine. The scoreboard decides.', '{b}Deal. Whoever is wrong says so in here.'],
  told: ['{b}Remember this one? {title} finished {score}.', '{b}I kept your message. {title}: {score}.', '{b}About that. {title} ended {score}, and I was the one who had it right.'],
  toldSorry: ['{b}Yes, yes. You had it, I did not.', '{b}I remember. I was hoping you did not.', '{b}One match. Come back when you have done it ten times.', '{b}The score says you. I will be quiet until tomorrow.'],
  toldThird: ['{b2}, that was quoted word for word. Painful.', '{a} keeps receipts. Good to know.', 'Somebody frame that message. {b2}, not you.', '{a}, one point. {b2}, zero. I am counting.'],
  won: ['{brag} {ticket}{score}, {profit}.', '{ticket}{score}. {brag} {profit}.'],
  lost: ['{sigh} {ticket}{score}, {profit}.', '{ticket}{score}. {sigh} {profit}.'],
  praise: ['{b}Well played. I mean that.', '{b}Good one. Do not let it go to your head.', '{b}Nicely done. Buy the group something.'],
  comfort: ['{b}It happens to all of us. Next one.', '{b}Chin up. The bet was fine, the ball was not.', '{b}Forget it. Tomorrow is another card.'],
  thanks: ['{b}Thank you. I will try to look surprised.', '{b}Kind of you. I will remember it.', '{b}Appreciated. Now watch me do it again.'],
  thanksLost: ['{b}Thank you. I needed that.', '{b}Kind words. The wallet still hurts.', '{b}I know. Give me an hour.'],
  snap: ['{b}Funny. Show me your last ticket, then we talk.', '{b}You waited all day to write that, did you?', '{b}Noted. I will answer with my next ticket.'],
  watch: ['You two never get tired, do you, {a}?', '{b2}, be nice. {a} has a long memory.', 'I only came to check the score and found {a} and {b2}.', '{a}, ignore {b2}. Everybody else does.'],
  chase: ['{b}There are {gap} RON between us this season. I can see you from here.', '{b}You are {gap} RON ahead of me. Do not get comfortable.', '{b}{gap} RON. That is all that stands between us.'],
  ahead: ['{b}{theirs} for me, {mine} for you. Bring a ladder.', '{b}I had not noticed. It is nice up here.', '{b}Come closer, then. I like company.'],
  chaseBack: ['{b}One good evening. That is all it takes.', '{b}Keep talking. I am reading prices meanwhile.', '{b}Laugh now. I will tag you when I pass.'],
  tableThird: ['{a} chasing {b2}. I will bring the snacks.', '{b2}, I would look behind me if I were you.', 'Wake me when one of you two is actually rich.'],
};

/** Who comes in third: somebody with a view on it, else the one who cares most about the first two. */
function third(social, topic, members, seed) {
  const rest = others(members, topic.a, topic.b), voting = rest.filter(k => topic.votes?.[k]?.vote);
  return closest(social, topic.a, voting.length ? voting : rest, seed);
}

/** A conversation by the rules: [{ who, text, to }] where `to` is the index of the line it answers ("old" = the old message). */
export function rulesTalk(state, topic, speakers, seed, said = []) {
  const social = socialState(state), { a, b } = topic, c = speakers[2], lines = [], used = new Set(said);
  const from = (list, key, values) => {   // the first wording nobody used lately
    const put = t => t.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '').replace(/\s+/g, ' ').trim();
    const all = list.map(t => t.startsWith('{b}') ? to_(values.call, put(t.slice(3))) : put(t)), start = hash(seed + key) % all.length;
    const text = [...all.slice(start), ...all.slice(0, start)].find(t => !used.has(t)) || all[start];
    used.add(text); return text.slice(0, TALK.maxText);
  };
  const say = (who, key, to, values = {}) => lines.push({ who, text: from(LINES[key], key + who, { a: tag(a), a2: name(a), b2: tag(b), boss: '@boss', ...values }), ...(to !== undefined && { to }) });
  const jab = (who, at, to) => { const text = from(voice(who).jab.map(t => t.replaceAll('{who}', tag(at)).replaceAll('{odds}', 'That price')), 'jab' + who, {}); lines.push({ who, text: text.includes('@') ? text : to_(at, text), to }); };
  const call = key => ({ call: key }), cold = relation(social, b, a) <= -1 || (relation(social, b, a) < 1 && hash(seed + 'cold') % 2);
  if (topic.kind === 'match') {
    const { leg, votes } = topic, why = k => votes[k].why.replace(/^No\. /, '');
    say(a, 'sayMatch', undefined, { title: leg.title, time: clock(leg.kickoff), label: leg.label, why: why(a) });
    say(b, 'against', 0, { ...call(a), why: why(b) });
    if (hash(seed + 'jab') % 2 && relation(social, a, b) <= -1) jab(a, b, 1); else say(a, relation(social, a, b) >= 1 ? 'backWarm' : 'backCold', 1, { ...call(b), label: leg.label });
    if (c) say(c, votes[c]?.vote > 0 ? 'withA' : votes[c]?.vote < 0 ? 'withB' : 'noSide', votes[c]?.vote > 0 ? 0 : votes[c]?.vote < 0 ? 1 : undefined, { why: votes[c]?.vote ? why(c) : '' });
    say(b, hash(seed + 'boss') % 3 ? 'deal' : 'boss', undefined, call(a));
  } else if (topic.kind === 'told') {
    say(a, 'told', 'old', { ...call(b), title: topic.title, score: topic.score });
    say(b, 'toldSorry', 0, call(a));
    if (c) say(c, 'toldThird');
  } else if (topic.kind === 'result') {
    const v = voice(a), pick = list => list[hash(seed + 'v') % list.length];
    say(a, topic.won ? 'won' : 'lost', undefined, { brag: pick(v.brag), sigh: pick(v.sigh), ticket: topic.ticket[0].toUpperCase() + topic.ticket.slice(1), score: topic.score ? ' (' + topic.score + ')' : '', profit: money(topic.profit) });
    if (cold) jab(b, a, 0); else say(b, topic.won ? 'praise' : 'comfort', 0, call(a));
    say(a, cold ? 'snap' : topic.won ? 'thanks' : 'thanksLost', 1, call(b));
    if (c && cold) say(c, 'watch');
  } else {
    say(a, 'chase', undefined, { ...call(b), gap: topic.gap.toFixed(2) });
    say(b, 'ahead', 0, { ...call(a), theirs: money(topic.theirs), mine: money(topic.mine) });
    say(a, 'chaseBack', 1, call(b));
    if (c) say(c, 'tableThird');
  }
  return lines;
}

/* ------------------------------------------------------ Groq's words --- */

const SYSTEM = 'You write a short group-chat exchange between betting AIs in a practice-money betting lab (no real money). It must read like a real conversation between characters who know each other, not like a round of statements: '
  + 'the first message opens the "topic", and every later message answers something that was just said. They argue, tease, defend themselves, give in or take sides, following their stated feelings, mood and betting style. '
  + 'When a speaker talks to another one it tags it with @ and the exact name, for example "@Elo ratings". "answers" is the number of the message it replies to (1 is the first one), or null. '
  + 'The first two speakers in "speakers" are the ones it is about and each of them writes at least twice when there are 5 or more messages. At most once somebody may ask the owner of the lab for an opinion, tagged @boss. '
  + 'Use ONLY the facts given: results, scores, prices, chances, picks and money must match exactly; never invent a match, a score or a number, and never work out new ones. A speaker keeps the view given for it. Do not repeat what was said "earlier". '
  + 'No betting advice to humans, never call a bet safe or certain. English, plain words, no emoji, no hashtags. 4 to 6 messages, each under 180 characters. '
  + 'Reply as JSON: {"messages":[{"from":"<key>","text":"...","answers":null}]} where from is one of the given keys. If there is a list "rejected", your first try had those mistakes: write the whole exchange again without them.' + STRICT;

/** What started the conversation, in plain facts. */
function about(topic) {
  const { a, b } = topic;
  if (topic.kind === 'match') return { whatHappened: name(a) + ' and ' + name(b) + ' disagree about a coming match: ' + name(a) + ' is for "' + topic.leg.label + '", ' + name(b) + ' is against it. ' + name(a) + ' opens.' };
  if (topic.kind === 'told') return { whatHappened: 'Before the match these two argued about "' + topic.label + '" in ' + topic.title + '. It finished ' + topic.score + ', so ' + name(a) + ' was right and ' + name(b) + ' was wrong. ' + name(a) + ' opens by answering the old message of ' + name(b) + '.' };
  if (topic.kind === 'result') return { whatHappened: name(a) + ' just ' + (topic.won ? 'won' : 'lost') + ' a bet: ' + topic.ticket + ' (' + topic.title + ')' + (topic.score ? ', final score ' + topic.score : '') + ', ' + money(topic.profit) + '.' + (topic.rival ? ' ' + name(b) + ' had the opposite result on the same match.' : '') + ' ' + name(a) + ' opens.' };
  return { whatHappened: name(a) + ' (' + money(topic.mine) + ' this season) is ' + topic.gap.toFixed(2) + ' RON behind ' + name(b) + ' (' + money(topic.theirs) + '). ' + name(a) + ' opens.' };
}

export async function groqTalk(state, topic, speakers, room, { now, usage, askJson }) {
  const social = socialState(state), old = topic.reply && social.live.find(m => m.id === topic.reply);
  const earlier = social.live.filter(m => m.room === room.id && m.text && !m.event && Date.parse(m.at) <= now).slice(-8).map(m => ({ from: m.who === 'you' ? 'the owner' : name(m.who), text: m.text }));
  const known = { group: room.title, topic: about(topic), speakers: facts(state, speakers, now), ...(topic.check && checkFacts(topic.check, speakers)) };
  const user = JSON.stringify({ ...known, ...(old && { theOldMessage: name(topic.b) + ': ' + old.text }), earlier });
  const ask = askJson || (await import('./groq.js')).askJson, out = await ask(SYSTEM, user, { usage, maxTokens: 1300 });
  if (!Array.isArray(out?.messages)) return null;
  // What was said before proves nothing: only the facts count, and the owner's own prices.
  const ok = factCheck(known, { said: earlier.filter(m => m.from === 'the owner').map(m => m.text), clubs: clubWords(state), usage });
  const read = messages => conversation(topic, cleanLines(onlyTrue(messages, ok), speakers, { maxText: TALK.maxText, maxLines: TALK.maxLines, tags: room.members }));
  const first = read(out.messages), rejected = first ? [] : out.messages.map(m => ({ text: m?.text, why: ok.problem(m?.text) })).filter(m => m.why);
  if (first || !rejected.length) return first;
  // Something made up took the rest of the talk with it: one more try, told what was wrong.
  return read((await ask(SYSTEM, JSON.stringify({ ...JSON.parse(user), rejected }), { usage, maxTokens: 1300 }))?.messages);
}

/** The lines when they make a conversation, else null. */
function conversation(topic, lines) {
  // A conversation: at least three lines, both of them speak, the right one opens and somebody answers somebody.
  if (lines.length < 3 || lines[0].who !== topic.a || !lines.some(l => l.who === topic.b) || !lines.some(l => l.to !== undefined || l.text.includes('@'))) return null;
  if (topic.reply) lines[0].to = 'old';
  return lines;
}

/* --------------------------------------------------------- the timing --- */

/**
 * At most one new conversation per engine pass. ctx: { matches, models, standings, tips }. Returns the messages written, [] when
 * it is not the time. They are put into social.live with the time each one is "sent", about a minute apart.
 */
export async function talkTick(state, ctx, { now = Date.now(), usage, askJson } = {}) {
  const social = socialState(state), talk = talkState(state, now), hour = new Date(now).getUTCHours() + new Date(now).getUTCMinutes() / 60, day = talk.day;
  talk.open = talk.open.filter(a => Date.parse(a.kickoff) > now - 2 * DAY);
  // The day's conversations are spread out: the morning may not use them all up.
  const share = most => Math.min(most, 1 + Math.floor(most * (hour - TALK.from) / (TALK.to - TALK.from - 2)));
  if (hour < TALK.from || hour >= TALK.to || talk.count >= share(TALK.perDay) || now - (talk.at || 0) < TALK.gap) return [];
  const list = [];
  for (const room of rooms(state)) {
    if (room.members.length < 2 || now - (talk.rooms[room.id] || 0) < TALK.roomGap) continue;
    // The owner is talking here right now: do not talk over it.
    if (social.live.some(m => m.room === room.id && Math.abs(now - Date.parse(m.at)) < 8 * MINUTE && !m.event)) continue;
    const found = [...oldArguments(state, talk, room, ctx.matches, now), ...results(state, social, room, now), ...arguable(state, social, room, { ...ctx, now }), ...(hour >= 10 ? table(state, room, day, now) : [])];
    for (const t of found) if (!talk.done.includes(t.id) && !(t.quiet && talk.quiet >= share(TALK.quietPerDay))) list.push({ ...t, room, weight: t.weight - (t.kind === talk.kind ? 12 : 0) - (room.id === talk.room ? 6 : 0) });
  }
  const topic = list.sort((x, y) => y.weight - x.weight || hash(day + x.id) - hash(day + y.id))[0];
  if (!topic) return [];
  const { room } = topic, seed = day + topic.id, c = room.members.length > 2 ? third(social, topic, room.members, seed) : null, speakers = [topic.a, topic.b, c].filter(Boolean);
  let lines = null, by = 'rules';
  if (usage && talk.groq < TALK.groqPerDay && !(usage.day === day && usage.calls >= TALK.reserve)) {
    talk.groq++;
    lines = await groqTalk(state, topic, speakers, room, { now, usage, askJson }).catch(() => null);
    if (lines) { by = 'groq'; talk.byGroq++; }
  }
  lines ||= rulesTalk(state, topic, speakers, seed, social.live.slice(-120).map(m => m.text));
  const n = ++talk.count, idOf = i => 'talk:' + day + '-' + n + ':' + i;
  let at = now;
  const made = lines.map((l, i) => {
    if (i) at += 25000 + Math.min(35000, l.text.length * 200) + hash(seed + i) % 15000;
    return { id: idOf(i), room: room.id, who: l.who, at: new Date(at).toISOString(), text: l.text, by, ...(l.to === 'old' ? { reply: topic.reply } : needsQuote(i, l.to, l.text) && { reply: idOf(l.to) }) };
  });
  social.live.push(...made);
  talk.done = [...talk.done, topic.id].slice(-120);
  if (topic.kind === 'told') talk.open = talk.open.filter(a => 'told:' + a.matchId !== topic.id);
  if (topic.kind === 'match') {
    const { leg } = topic, first = who => made.find(m => m.who === who);
    talk.open = [...talk.open, { matchId: leg.matchId, room: room.id, kickoff: leg.kickoff, title: leg.title, label: leg.label, market: leg.market, side: leg.side, line: leg.line, for: { who: topic.a, id: first(topic.a).id }, against: { who: topic.b, id: first(topic.b).id } }].slice(-20);
  }
  Object.assign(talk, { at: now, kind: topic.kind, room: room.id, quiet: talk.quiet + (topic.quiet ? 1 : 0) });
  talk.rooms[room.id] = now;
  return made;
}

/** Who was talking in a room a moment ago: a message of the owner without a name is meant for them. */
export function lastTalkers(state, room, at) {
  const recent = (state.social?.live || []).filter(m => m.room === room && m.id.startsWith('talk:') && Date.parse(m.at) <= at && Date.parse(m.at) > at - 45 * MINUTE);
  return [...new Set(recent.reverse().map(m => m.who))];
}
