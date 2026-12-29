import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECOND, nextGoalChance, nextGoalPrice, secondHalfGoal, secondNow, stillToCome } from './secondHalf.js';
import { AI } from './strategies.js';
import { rememberBreak, secondHalfPrices } from '../secondHalfPrices.js';
import { getLatePrice, getMatches, getResults } from '../feed.js';
import { grade } from '../../src/services/practice.js';
import { legOutcome } from '../../src/services/betAnalysis.js';
import { explainTicket } from '../../src/services/explainTicket.js';

const MIN = 60000, NOW = Date.parse('2026-12-30T17:00:00Z');
const PAUSE = { minute: 45, onTarget: 4 }, LINE = { line: 2.5, over: 1.72, under: 2.1 };   // about 2.9 goals expected
const playing = (id, second = {}) => ({ id, home_team: 'Home ' + id, away_team: 'Away ' + id, commence_time: new Date(NOW - 80 * MIN).toISOString(), statusName: 'STATUS_SECOND_HALF', sport_title: 'Test', bookmakers: [],
  second: { minute: 62, home: 2, away: 0, onTarget: 7, shots: 18, corners: 6, ...second } });
const wallet = (tickets = []) => ({ deposit: 20000, tickets }), quote = (over = 1.42, line = 2.5, under = 2.6) => ({ line, over, under, goalsLine: LINE });
const bets = async (matches, get = async () => quote(), seen) => { const state = { secondHalf: { seen: seen || Object.fromEntries(matches.map(m => [m.id, { at: NOW - 20 * MIN, ...PAUSE }])) } }; return secondHalfGoal(wallet(), matches, { now: NOW, secondHalf: await secondHalfPrices(state, matches, { now: NOW, get }) }); };

test('the chance of another goal is what past matches showed', () => {
  assert.ok(Math.abs(stillToCome(45) - 1) < 0.01 && Math.abs(stillToCome(60) - 0.70) < 0.02 && Math.abs(stillToCome(75) - 0.39) < 0.02 && stillToCome(97) === 0);
  const usual = (minute, home, away, goals = 2.9) => nextGoalChance(goals, { minute, home, away, since: { minutes: minute - 45, onTarget: 0.09 * (minute - 45) } });
  assert.ok(Math.abs(usual(60, 2, 0) - 0.70) < 0.02 && Math.abs(usual(70, 2, 0) - 0.60) < 0.03 && Math.abs(usual(46, 2, 0) - 0.82) < 0.02);
  assert.ok(usual(60, 1, 1) < usual(60, 2, 0));
  const lively = nextGoalChance(2.9, { minute: 60, home: 2, away: 0, since: { minutes: 15, onTarget: 4 } }), dull = nextGoalChance(2.9, { minute: 60, home: 2, away: 0, since: { minutes: 15, onTarget: 0 } });
  assert.ok(lively > 0.73 && dull < 0.68 && lively < 0.8, lively + ' ' + dull);
});

test('it looks only at 2-0, 1-1 and 2-1 in minutes 55 to 75 that are still being played', () => {
  const now = g => secondNow(playing('a', g), PAUSE);
  assert.deepEqual(now({}).since, { minutes: 17, onTarget: 3 });
  for (const g of [{ home: 0, away: 2 }, { home: 1, away: 1 }, { home: 1, away: 2 }, { minute: SECOND.from }, { minute: SECOND.to }]) assert.ok(now(g), JSON.stringify(g));
  for (const g of [{ home: 0, away: 0 }, { home: 1, away: 0 }, { home: 3, away: 0 }, { home: 2, away: 2 }, { minute: 54 }, { minute: 76 }, { onTarget: 5 }, { onTarget: undefined }, { pause: true }]) assert.equal(now(g), null, JSON.stringify(g));
  assert.equal(secondNow(playing('a'), undefined), null, 'without the shots at half-time nobody can tell'); assert.equal(secondNow({ id: 'x' }, PAUSE), null);
});

test('a bet on one more goal: 5 RON, over the goals there are, with everything it saw', async () => {
  const [t] = await bets([playing('a')]), [l] = t.selections;
  assert.deepEqual([t.strategy, t.stake, t.totalOdds, l.market, l.side, l.line, l.selection, l.bookmaker], ['liveGoal', 5, 1.42, 'total', 'over', 2.5, 'Total goals - over 2.5', 'DraftKings']);
  assert.deepEqual([l.live.minute, l.live.score, l.live.since], [62, '2-0', { minutes: 17, onTarget: 3 }]); assert.ok(l.probability > 0.65 && l.probability < 0.8 && l.expectedGoals > 2.7);
  const text = explainTicket(t); assert.match(text, /2-0 in minute 62, with 3 shots on target in the 17 minutes since half-time/); assert.match(text, /5 RON/); assert.ok(!/undefined|NaN/.test(text + t.rationale), text);
  const two = await bets([playing('a', { home: 1, away: 2 })], async () => quote(1.42, 3.5)); assert.equal(two[0].selections[0].line, 3.5);
  assert.equal((await bets(Array.from({ length: 12 }, (_, i) => playing('m' + i)))).length, 12, 'no limit on the number');
});

test('no bet on a poor price, an old one, or the price for another score', async () => {
  for (const [q, why] of [[quote(1.24), 'too low'], [quote(1.27, 2.5, 3.6), 'poor'], [quote(2.4, 2.5, 1.6), 'far too good: an old price'], [quote(1.42, 3.5), 'two more goals'], [quote(1.42, 1.5), 'from before the last goal'], [quote(1.42, 2.5, 1.3), 'no margin a bookmaker has'], [null, 'none']])
    assert.equal((await bets([playing('a')], async () => q)).length, 0, why);
  assert.equal(nextGoalPrice({ ...quote(), goalsLine: { line: NaN } }, playing('a').second), null);
});

test('the shots at half-time are remembered between passes, and forgotten after the match', async () => {
  const state = {}, pause = { ...playing('a', { minute: 45, pause: true, onTarget: 4 }) };
  rememberBreak(state, [pause, playing('late', { minute: 58 }), playing('early', { minute: 48, onTarget: 3 })], NOW - 20 * MIN);
  assert.deepEqual(Object.entries(state.secondHalf.seen).map(([id, s]) => [id, s.minute, s.onTarget]), [['a', 45, 4], ['early', 48, 3]]);
  const online = JSON.parse(JSON.stringify(state)), asked = [];
  const found = await secondHalfPrices(online, [playing('a'), playing('late'), playing('dull', { onTarget: 4 })], { now: NOW, get: async id => { asked.push(id); return quote(); } });
  assert.deepEqual([asked, [...found.keys()]], [['a'], ['a']]);
  rememberBreak(online, [], NOW + 4 * 60 * MIN); assert.deepEqual(online.secondHalf.seen, {});
});

test('ESPN is asked little: not for matches already bet on, at most 20 a pass, and not again after a refusal', async () => {
  const many = Array.from({ length: 40 }, (_, i) => playing('m' + i)), seen = () => ({ secondHalf: { seen: Object.fromEntries(many.map(m => [m.id, { at: NOW, ...PAUSE }])) } }); let calls = 0;
  await secondHalfPrices(seen(), many, { now: NOW, taken: new Set(['m0']), get: async id => { calls++; assert.notEqual(id, 'm0'); return quote(); } }); assert.equal(calls, 20);
  calls = 0; assert.equal((await secondHalfPrices(seen(), many, { now: NOW, get: async () => { calls++; throw new Error('HTTP 403'); } })).size, 0); assert.ok(calls <= 2, String(calls));
});

const answer = data => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
async function withFetch(reply, run) { const real = globalThis.fetch, asked = []; globalThis.fetch = async url => { asked.push(String(url)); return reply(String(url)); }; try { return { value: await run(), asked }; } finally { globalThis.fetch = real; } }

test('the live line comes from DraftKings in one request (Benfica - Sporting CP, 30 Dec 2026)', async () => {
  const items = [{ provider: { name: 'DraftKings' }, overUnder: 2.5, overOdds: -140, underOdds: 110 }, { provider: { name: 'Bet 365' } }, { provider: { name: 'DraftKings - Live Odds' }, overUnder: 3.5, overOdds: 125, underOdds: -172 }];
  const { value, asked } = await withFetch(() => answer({ items }), () => getLatePrice('401885350'));
  assert.equal(asked.length, 1); assert.deepEqual([value.line, value.over, value.goalsLine.line], [3.5, 2.25, 2.5]); assert.ok(Math.abs(value.under - 1.58) < 0.01);
  assert.equal((await withFetch(() => answer({ items: items.slice(0, 2) }), () => getLatePrice('1'))).value, null, 'no live price');
});

test('the feed tells the second half and the break, and results the minute of every goal', async () => {
  const side = (homeAway, score) => ({ homeAway, score: String(score), team: { id: homeAway, name: homeAway }, statistics: [{ name: 'shotsOnTarget', displayValue: '3' }] }), goal = m => ({ scoringPlay: true, clock: { displayValue: m } });
  const event = (id, name, state, clock, details = []) => ({ id, uid: 's:600~l:700~e:' + id, date: new Date().toISOString(), status: { displayClock: clock, period: 2, type: { name, state, completed: state === 'post' } }, competitions: [{ competitors: [side('home', 2), side('away', 1)], details }] });
  const events = [event('1', 'STATUS_HALFTIME', 'in', 'HT'), event('2', 'STATUS_SECOND_HALF', 'in', "63'"), event('3', 'STATUS_FIRST_HALF', 'in', "20'"), event('4', 'STATUS_FULL_TIME', 'post', "90'", [goal("90'+2'"), goal("12'"), goal("70'")])];
  const { value: matches } = await withFetch(() => answer({ events }), () => getMatches({ force: true })), of = id => matches.find(m => m.id === id);
  assert.deepEqual([of('1').second.minute, of('1').second.pause, of('2').second.minute, of('2').second.pause, of('2').second.onTarget, of('3').second, of('2').live], [45, true, 63, undefined, 6, undefined, undefined]);
  const before = [...events, event('5', 'STATUS_FULL_TIME', 'post', "90'")].map(e => ({ ...e, date: new Date(Date.now() - 24 * 60 * MIN).toISOString() }));   // yesterday's: those still in play stay on the list after midnight
  assert.deepEqual((await withFetch(() => answer({ events: before }), () => getMatches({ force: true }))).value.map(m => m.id), ['1', '2', '3']);
  assert.deepEqual((await withFetch(() => answer({ events }), () => getResults(['20261230']))).value.results['4'].goals, [12, 70, 90]);
});

test('settled on the final score; a goal right after the bet is a refund', async () => {
  const [t] = await bets([playing('a')]), result = (homeScore, awayScore, goals) => ({ a: { homeTeam: 'Home a', awayTeam: 'Away a', homeScore, awayScore, goals, winningSelection: 'Home a' } });
  assert.equal(grade(t, result(2, 0, [10, 30])), 'lost'); assert.equal(grade(t, result(2, 1, [10, 30, 80])), 'won'); assert.equal(grade(t, result(3, 1, [10, 30, 66, 90])), 'won');
  assert.equal(grade(t, result(2, 1, [10, 30, 64])), 'void', 'within 3 minutes'); assert.equal(grade(t, result(2, 1, undefined)), 'void', 'nobody knows when it came');
  const leg = { ...t.selections[0], result: '2–1' }; assert.equal(legOutcome({ ...leg, firstGoal: 80 }), 'won'); assert.equal(legOutcome({ ...leg, firstGoal: 64 }), null); assert.equal(legOutcome({ ...leg, result: '2–0' }), 'lost');
  const before = { ...leg, live: undefined }; assert.equal(legOutcome(before), 'won', 'a bet from before kick-off needs no minute');
  assert.equal(grade({ selections: [{ ...before, side: 'under', line: 2.5 }] }, result(1, 1, [])), 'won');
});

test('one AI, both halves: a bet before half-time does not stop one after it, but never twice in the same half', async () => {
  const early = { ...playing('a'), statusName: 'STATUS_FIRST_HALF', second: undefined, live: { minute: 20, home: 0, away: 0, onTarget: 3, shots: 7, corners: 2 } }, firstHalf = { early: new Map(), live: new Map([['a', { over: 1.75, under: 2, goals: 2.9 }]]) };
  const [first] = AI.liveGoal.run(wallet(), [early], { now: NOW - 45 * MIN, firstHalf }); assert.deepEqual([first.strategy, first.selections[0].market], ['liveGoal', 'ht_total']);
  const state = { secondHalf: { seen: { a: { at: NOW, ...PAUSE } } } }, ctx = { now: NOW, secondHalf: await secondHalfPrices(state, [playing('a')], { now: NOW, get: async () => quote() }) };
  const [second] = AI.liveGoal.run(wallet([first]), [playing('a')], ctx); assert.deepEqual([second.strategy, second.selections[0].market, second.selections[0].line], ['liveGoal', 'total', 2.5]);
  assert.deepEqual(AI.liveGoal.run(wallet([first, second]), [playing('a')], ctx), []); assert.deepEqual(AI.liveGoal.run(wallet([first, second]), [early], { now: NOW, firstHalf }), []);
  assert.match(explainTicket(first), /0-0 in minute 20.*before half-time/); assert.match(explainTicket(second), /2-0 in minute 62.*one more goal/);
  assert.equal(AI.liveGoal.run(wallet(), [early, playing('b')], { now: NOW, firstHalf, secondHalf: new Map([['b', ctx.secondHalf.get('a')]]) }).length, 2, 'two matches at once, one in each half');
});
