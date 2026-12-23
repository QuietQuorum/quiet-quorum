import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { chatTick, makePoll, mentioned, ownerAction, responders, settlePolls } from './chatroom.js';
import { processInbox, sealMessage } from './inbox.js';
import { AIS } from '../src/services/aiCatalog.js';
import { roomActivity } from '../src/services/chatView.js';
import { speaks, voiceOf } from '../src/services/interviewSound.js';
import { brief, distinct, editions, openStory, paper, profile, stories } from '../src/services/newsroom.js';

const HOUR = 3600000, DAY = 24 * HOUR, NOW = Date.parse('2026-12-12T18:30:00Z');
const iso = ms => new Date(ms).toISOString();
let n = 0;
const leg = (id, side, price, at, result) => ({ matchId: id, matchTitle: 'H' + id + ' vs A' + id, teams: ['H' + id, 'A' + id], competition: 'Test League', market: 'h2h', side, selection: side === 'draw' ? 'Draw' : (side === 'home' ? 'H' : 'A') + id,
  price, matchDate: iso(at), result, marketProbability: 0.95 / price, closingPrice: price * 0.96 });
const ticket = (strategy, status, stake, legs, settledHoursAgo = 2) => ({ id: 't' + (++n), source: 'ai', strategy, status, stake, season: 1, totalOdds: legs.reduce((p, l) => p * l.price, 1), potentialReturn: stake * legs.reduce((p, l) => p * l.price, 1),
  datePlaced: iso(NOW - 3 * DAY), matchDate: legs[0].matchDate, settledAt: status === 'pending' ? undefined : iso(NOW - settledHoursAgo * HOUR), selections: legs, explanation: 'A clear favourite: the market likes it. It has to win.' });
const past = NOW - 5 * HOUR, soon = NOW + DAY;
function world() {
  return { ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), social: undefined, tickets: [
    ticket('elo', 'won', 20, [leg('1', 'home', 2.5, past, '2–0')]), ticket('skeptic', 'lost', 5, [leg('1', 'away', 3.1, past, '2–0')]),
    ticket('favorites', 'lost', 40, [leg('1', 'home', 2.5, past, '2–0'), leg('2', 'home', 1.5, past, '1–0'), leg('3', 'home', 1.6, past, '0–1')]),
    ticket('elo', 'pending', 4, [leg('9', 'home', 2, soon)]), ticket('skeptic', 'pending', 4, [leg('9', 'away', 3.6, soon)]) ] };
}

test('the owner writes: the named AI answers with real facts, once, and the message is marked read', async () => {
  const s = world();
  ownerAction(s, { id: 'a1', type: 'message', room: 'lounge', text: 'Elo ratings, what is your next pick?' }, NOW);
  ownerAction(s, { id: 'a1', type: 'message', room: 'lounge', text: 'sent twice' }, NOW);
  assert.equal(s.social.live.length, 1, 'the same message is kept once');
  assert.equal(await chatTick(s, { now: NOW }), 1);
  const [mine, answer] = s.social.live.filter(m => !m.event);
  assert.ok(mine.seen);
  assert.equal(answer.who, 'elo');
  assert.match(answer.text, /H9 vs A9: H9 @ 2/);
  assert.equal(answer.reply, 'you:a1');
  assert.equal(await chatTick(s, { now: NOW }), 0, 'answered only once');
});

test('private chats, closed rooms and bad input', async () => {
  const s = world();
  ownerAction(s, { id: 'b1', type: 'message', room: 'you-skeptic', text: 'Why did you back that?\u0000' }, NOW);
  await chatTick(s, { now: NOW });
  assert.ok(s.social.live.every(m => m.event || m.room === 'you-skeptic'));
  assert.equal(s.social.live.filter(m => !m.event)[1].who, 'skeptic');
  assert.throws(() => ownerAction(s, { type: 'message', room: 'you-nobody', text: 'hi' }, NOW), /closed/);
  assert.throws(() => ownerAction(s, { type: 'message', room: 'dm-elo-poisson', text: 'hi' }, NOW), /closed/);
  assert.throws(() => ownerAction(s, { type: 'message', room: 'lounge', text: '   ' }, NOW), /empty/);
  assert.throws(() => ownerAction(s, { type: 'react', message: 'you:b1', reaction: '__proto__' }, NOW), /Unknown/);
});

test('names are found in a message, the longest first', () => {
  const all = Object.keys(AIS);
  assert.deepEqual(mentioned('Favorites singles, are you there?', all), ['favSingles']);
  assert.deepEqual(mentioned('what does the skeptic think of RATIONMEAL', all).sort(), ['rationmeal', 'skeptic']);
  assert.deepEqual(mentioned('nobody in particular', all), []);
  const s = world();
  assert.equal(responders(s, 'lounge', [{ id: 'you:x', text: 'good evening' }]).length, 3);
  assert.ok(responders(s, 'lounge', [{ id: 'you:x', text: 'good evening everyone' }]).length > 8, 'everyone is asked, everyone answers');
});

test('reactions: one each, changed or taken back', () => {
  const s = world();
  ownerAction(s, { id: 'r', type: 'message', room: 'lounge', text: 'hello' }, NOW);
  ownerAction(s, { type: 'react', message: 'you:r', reaction: 'like' }, NOW);
  ownerAction(s, { type: 'react', message: 'you:r', reaction: 'fire' }, NOW);
  assert.deepEqual(s.social.reacts['you:r'], { fire: ['you'] });
  ownerAction(s, { type: 'react', message: 'you:r', reaction: null }, NOW);
  assert.equal(s.social.reacts['you:r'], undefined);
});

test('a poll: AIs vote with their own bets, the owner votes before kick-off, the result decides', () => {
  const s = world();
  s.social = { relations: {}, mood: {}, chats: [], cursor: 0, notes: [] };
  const m = makePoll(s, NOW);
  assert.equal(m.poll.kind, 'match');
  assert.equal(m.poll.votes.elo, 'home'); assert.equal(m.poll.votes.skeptic, 'away');
  ownerAction(s, { type: 'vote', poll: m.id, option: 'home' }, NOW);
  assert.throws(() => ownerAction(s, { type: 'vote', poll: m.id, option: 'home', at: soon + 1 }, soon + 2), /closed/);
  assert.equal(settlePolls(s, soon + 3 * HOUR).length, 0, 'no result yet');
  for (const t of s.tickets) for (const l of t.selections) if (l.matchId === '9') l.result = '1–0';
  assert.equal(settlePolls(s, soon + 3 * HOUR).length, 1);
  assert.equal(m.poll.answer, 'home');
  assert.match(s.social.live.at(-1).text, /Poll closed: H9.*So did you, boss\./);
  assert.equal(settlePolls(s, soon + 4 * HOUR).length, 0);
});

test('online messages arrive through the encrypted inbox; strangers are ignored', async () => {
  const key = crypto.randomBytes(32), s = world(), got = [];
  const line = (id, message) => JSON.stringify({ event: 'message', id, time: Math.floor(NOW / 1000), message });
  await processInbox({ key, state: s, place: () => assert.fail('not a ticket'), chat: a => got.push(a), now: NOW, fetchLines: async () => [
    line('1', sealMessage(key, { id: 'm1', kind: 'chat', at: NOW - HOUR, action: { type: 'message', room: 'lounge', text: 'salut' } })),
    line('2', sealMessage(crypto.randomBytes(32), { id: 'm2', kind: 'chat', at: NOW, action: { type: 'message', room: 'lounge', text: 'intruder' } })) ] });
  assert.deepEqual(got, [{ type: 'message', room: 'lounge', text: 'salut', id: 'm1', at: NOW - HOUR }]);
});

test('every story opens: an article, an interview and numbers taken from the tickets', () => {
  const s = world(), { items } = stories(s, { now: NOW });
  assert.deepEqual([...new Set(items.map(i => i.kind))].sort(), ['clash', 'loss', 'win']);
  for (const i of items) {
    const o = openStory(s, i), all = JSON.stringify([o.headline, o.intro, o.paras, o.qa, o.lessons]);
    assert.ok(o.paras.length && o.qa.length >= 4 && o.lessons.length && o.tickets.length, i.kind);
    assert.ok(!/\{\w+\}|undefined|NaN/.test(all), i.kind + ': ' + all);
    assert.ok(o.qa.every(x => o.guests.includes(x.who)));
  }
  const b = brief(s, s.tickets[0]);
  assert.equal(b.rec.profit, 30); assert.ok(Math.abs(b.p - 0.38) < 1e-9); assert.ok(b.clv > 0.04);
  assert.equal(b.next.id, s.tickets[3].id);
  assert.deepEqual(stories(s, { now: NOW }), stories(s, { now: NOW }), 'the same tickets always tell the same story');
});

test('the weekly paper waits for Sunday, and a profile adds up', () => {
  const s = world();
  assert.deepEqual(editions(s, NOW), []);
  const [week] = editions(s, NOW + 3 * DAY), p = paper(s, week);
  assert.equal(p.total.n, 3); assert.equal(p.best.key, 'elo'); assert.equal(p.worst.key, 'favorites');
  assert.equal(p.total.profit, 30 - 5 - 40);
  assert.equal(p.leagues[0].n, 4, 'the same pick on two tickets counts once');
  assert.ok(p.lead && p.others.every(o => o.ai !== p.lead.ai));
  const who = profile(s, 'elo', NOW);
  assert.equal(who.rec.profit, 30); assert.equal(who.rank.place, 1); assert.equal(who.open.length, 1); assert.ok(who.stories.length >= 2);
});

test('the same headline about the same AI is listed once within three days', () => {
  const s = (id, ai, at) => ({ id, ai, at, headline: ai + ' has lost four in a row' });
  assert.deepEqual(distinct([s('a', 'elo', NOW), s('b', 'elo', NOW - HOUR), s('c', 'poisson', NOW - HOUR), s('d', 'elo', NOW - 5 * DAY)]).map(x => x.id), ['a', 'c', 'd']);
});

test('interview voices: one per character, sounding on words and never on spaces', () => {
  assert.deepEqual(voiceOf('elo'), voiceOf('elo'));
  assert.notDeepEqual(voiceOf('elo'), voiceOf('skeptic'));
  assert.deepEqual([...'A fine day.'].map((_, i) => speaks('A fine day.', i) ? 1 : 0), [1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0]);
});

test('the council room: debate, bet card with the vote, RATIONMEAL and the result, each once; held bets are not shown', async () => {
  const s = world(), at = iso(NOW - 3 * HOUR);
  s.daily = { meetings: [], ai: {}, messages: [
    { id: 'm2', day: '2026-12-12', at, verdict: 'sent', odds: 2.4, chance: 0.41, yes: 3, no: 1, votes: { elo: 1, skeptic: -1 }, result: null,
      legs: [{ pickId: 'p', matchId: '9', title: 'H9 vs A9', competition: 'Test League', kickoff: iso(soon), side: 'home', selection: 'H9', price: 2.4, verdict: 'wait' }],
      debate: [{ who: 'chair', text: 'Shall we?' }, { who: 'elo', text: 'H9 is stronger.' }, { who: 'chair', text: 'Sent.' }], rationmeal: { at, decision: 'followed', reason: 'Placed 20 RON at 2.40.' } },
    { id: 'm1', day: '2026-12-11', at: iso(NOW - 27 * HOUR), verdict: 'held', odds: 2.2, chance: 0.4, yes: 1, no: 2, votes: {}, legs: [{ title: 'SECRET', selection: 'SECRET', price: 2.2 }], debate: [{ who: 'chair', text: 'SECRET' }], result: null } ] };
  await chatTick(s, { now: NOW }); await chatTick(s, { now: NOW });
  const room = () => s.social.live.filter(m => m.room === 'council');
  assert.deepEqual(room().map(m => m.who), ['chair', 'chair', 'elo', 'chair', 'rationmeal']);
  assert.ok(!JSON.stringify(room()).includes('SECRET'));
  assert.deepEqual(s.social.reacts['council:m2:bet'], { like: ['elo'], dislike: ['skeptic'] });
  ownerAction(s, { id: 'q', type: 'message', room: 'council', text: 'Why this one?' }, NOW);
  await chatTick(s, { now: NOW });
  assert.equal(room().at(-1).who, 'elo'); assert.match(room().at(-1).text, /H9 is stronger/);
  Object.assign(s.daily.messages[0], { result: { status: 'won', odds: 2.4, at: iso(NOW) }, scores: ['1–0'] });
  await chatTick(s, { now: NOW });
  assert.equal(room().find(m => m.bet).bet.result, 'won');
  assert.match(room().find(m => m.id === 'council:m2:result').text, /came in at 2\.40\. H9 vs A9 1–0\. Bets sent to you so far: 1 of 1 won/);
});

test('groups vote for a picture once a month, and the group page counts messages, not events', async () => {
  const s = world();
  await chatTick(s, { now: NOW }); await chatTick(s, { now: NOW + HOUR });
  const events = s.social.live.filter(m => m.event), lounge = s.social.pictures.lounge;
  assert.equal(events.filter(m => m.room === 'lounge').length, 1);
  assert.ok(lounge.votes >= lounge.of / 3 && lounge.votes <= lounge.of);
  const a = roomActivity([{ id: '1', who: 'elo', at: NOW }, { id: '2', who: 'elo', at: NOW - DAY }, { id: '3', who: 'you', at: NOW - 10 * DAY }, { id: '4', who: 'elo', at: NOW, event: true }], ['elo', 'poisson'], { 1: { like: ['poisson', 'you'] } }, NOW);
  assert.deepEqual([a.total, a.week, a.reactions, a.days.length, a.days.at(-1).count], [3, 2, 2, 14, 1]);
  assert.deepEqual(a.people.map(p => [p.key, p.count]), [['elo', 2], ['you', 1], ['poisson', 0]]);
});
