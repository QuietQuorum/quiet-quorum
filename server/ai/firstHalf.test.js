import test from 'node:test';
import assert from 'node:assert/strict';

process.env.ODDS_API_KEY = '';
const { EARLY, LIVE, earlyGoal, expectedGoals, goalChance, liveChance, liveGoal } = await import('./firstHalf.js');
const { firstHalfPrices } = await import('../firstHalfPrices.js');
const { getFirstHalfPrice, getMatches, getResults, readFirstHalf } = await import('../feed.js');
const { explainTicket } = await import('../../src/services/explainTicket.js');
const { grade } = await import('../../src/services/practice.js');
const { legOutcome } = await import('../../src/services/betAnalysis.js');

const MIN = 60000, NOW = Date.parse('2026-12-26T14:00:00Z');
const match = (id, minutes = 60, extra = {}) => ({ id, league: '700', sport_title: 'League', home_team: 'H' + id, away_team: 'A' + id, commence_time: new Date(NOW + minutes * MIN).toISOString(), statusName: 'STATUS_SCHEDULED',
  bookmakers: [{ title: 'DraftKings', markets: [{ key: 'total', title: 'Total goals', outcomes: [{ name: 'over 2.5', side: 'over', line: 2.5, price: 1.5 }, { name: 'under 2.5', side: 'under', line: 2.5, price: 2.6 }] }] }], ...extra });
const playing = (id, live) => match(id, -20, { statusName: 'STATUS_FIRST_HALF', live: { minute: 20, home: 0, away: 0, onTarget: 3, shots: 7, corners: 2, ...live } });
const wallet = (tickets = []) => ({ deposit: 20000, tickets });
const prices = (early = {}, live = {}) => ({ early: new Map(Object.entries(early)), live: new Map(Object.entries(live)) });

test('the goals line gives the expected goals, and those give the chance of an early goal', () => {
  assert.ok(Math.abs(expectedGoals({ line: 2.5, over: 1.9, under: 1.9 }) - 2.674) < 0.01, 'an even over/under 2.5');
  assert.ok(expectedGoals({ line: 3.5, over: 1.9, under: 1.9 }) > 3.6);
  for (const bad of [{}, { line: 3, over: 1.9, under: 1.9 }, { line: 2.5, over: 1.9 }, { line: 2.5, over: 3, under: 3 }]) assert.ok(Number.isNaN(expectedGoals(bad)));
  assert.ok(goalChance(3.4) > 0.79 && goalChance(3.4) < 0.81);
  assert.ok(liveChance(2.9, 20, 2) > liveChance(2.9, 30, 2) && liveChance(2.9, 20, 4) > liveChance(2.9, 20, 2));
  assert.ok(Math.abs(liveChance(2.9, 20, 2) - 0.56) < 0.02);
});

test('Early Goal takes every match that is good enough, without a daily limit, until the wallet is empty', () => {
  const good = { over: 1.26, under: 3.6, goals: 3.3 };
  const many = Array.from({ length: 25 }, (_, i) => match('m' + i, 20 + i));
  const tickets = earlyGoal(wallet(), many, { now: NOW, firstHalf: prices(Object.fromEntries(many.map(m => [m.id, good]))) });
  assert.equal(tickets.length, 20, '20 x 10 RON is the whole wallet');
  const [t] = tickets, [leg] = t.selections;
  assert.deepEqual([t.strategy, t.stake, leg.market, leg.side, leg.line, leg.price], ['earlyGoal', EARLY.stake, 'ht_total', 'over', 0.5, 1.26]);
  assert.match(explainTicket(t), /3\.3 goals in the whole match[\s\S]*a goal in the first half at 1\.26/);
  const one = (quote, m = match('x')) => earlyGoal(wallet(), [m], { now: NOW, firstHalf: prices({ x: quote }) }).length;
  assert.equal(one(good), 1);
  assert.equal(one({ ...good, over: 1.2 }), 0, 'too expensive');
  assert.equal(one({ ...good, over: 3.6 }), 0, 'too good to be true: the under price by mistake');
  assert.equal(one({ over: 1.45, under: 2.7, goals: 2.6 }), 0, 'few goals expected');
  assert.equal(one(good, match('x', 180)), 0, 'more than two hours away');
  assert.equal(one(good, match('x', 60, { resumed: true })), 0);
  assert.deepEqual(earlyGoal(wallet(), [match('x')], { now: NOW }), [], 'no prices this pass');
  assert.deepEqual(earlyGoal(wallet(tickets.slice(0, 1)), [many[Number(leg.matchId.slice(1))]], { now: NOW, firstHalf: prices({ [leg.matchId]: good }) }), [], 'one bet per match');
});

test('Live Goal bets only on a 0-0 in minutes 15 to 30 with shots on target', () => {
  const quote = { over: 1.75, under: 2, goals: 2.9 }, bet = (live, q = quote) => liveGoal(wallet(), [playing('a', live)], { now: NOW, firstHalf: prices({}, { a: q }) });
  const [t] = bet({});
  assert.equal(t.stake, LIVE.stake);
  assert.deepEqual(t.selections[0].live, { minute: 20, onTarget: 3, shots: 7, corners: 2 });
  assert.match(explainTicket(t), /0-0 in minute 20, with 3 shots on target \(7 shots, 2 corners\)/);
  for (const live of [{ minute: 14 }, { minute: 31 }, { home: 1 }, { onTarget: 1 }, { onTarget: undefined }, { minute: NaN }]) assert.deepEqual(bet(live), [], JSON.stringify(live));
  assert.deepEqual(bet({}, { ...quote, over: 1.3 }), [], 'an old price, far below fair');
  assert.deepEqual(bet({}, { ...quote, over: 2.6 }), [], 'a price this good is a mistake');
  assert.deepEqual(liveGoal(wallet(), [match('a')], { now: NOW, firstHalf: prices({}, { a: quote }) }), [], 'not started');
});

test('a live bet counts only when the goal comes more than 3 minutes after it', () => {
  const [t] = liveGoal(wallet(), [playing('a')], { now: NOW, firstHalf: prices({}, { a: { over: 1.75, under: 2, goals: 2.9 } }) });
  const result = (htHome, firstGoal) => ({ a: { homeTeam: 'Ha', awayTeam: 'Aa', homeScore: 2, awayScore: 0, winningSelection: 'Ha', htHome, htAway: 0, firstGoal } });
  assert.equal(grade(t, result(1, 24)), 'won');
  assert.equal(grade(t, result(1, 23)), 'void', 'the price was probably old');
  assert.equal(grade(t, result(1, 19)), 'void', 'the goal was already in');
  assert.equal(grade(t, result(1, undefined)), 'void', 'goal minute unknown');
  assert.equal(grade(t, result(0, 60)), 'lost');
  const leg = { ...t.selections[0], result: '2–0', halfTime: '1–0' };
  assert.equal(legOutcome({ ...leg, firstGoal: 30 }), 'won');
  assert.equal(legOutcome({ ...leg, firstGoal: 22 }), null, 'shown as refunded');
  const [early] = earlyGoal(wallet(), [match('a')], { now: NOW, firstHalf: prices({ a: { over: 1.26, under: 3.6, goals: 3.3 } }) });
  assert.equal(grade(early, result(1, 1)), 'won', 'a bet before kick-off has no such rule');
});

// As ESPN sent them on 21 Dec 2026 (Leeds at Aston Villa, and a match in play).
const row = ([line, price]) => ({ type: { name: '1st Half Total' }, current: { target: { value: line }, over: { decimal: price } } });
const VILLA = [[1.5, 2.68], [2.5, 6.24], [0.5, 1.36], [1.5, 1.42], [2.5, 1.09], [0.5, 2.93]].map(row), PLAY = [[1.5, 9.5], [0.5, 2.64], [1.5, 1.01], [0.5, 1.4]].map(row);

test('ESPN lists the overs first and the unders after them, all called "over"', () => {
  assert.deepEqual(readFirstHalf([{ type: { name: 'Correct Score' } }, ...VILLA]), { over: 1.36, under: 2.93 });
  assert.deepEqual(readFirstHalf(PLAY), { over: 2.64, under: 1.4 });
  for (const bad of [undefined, [], VILLA.slice(0, 3), [[1.5, 2.6], [1.5, 1.4]].map(row), [[0.5, 1.36], [0.5, 1.2]].map(row)]) assert.equal(readFirstHalf(bad), null);
});

const answer = body => ({ ok: true, json: async () => body });
async function withFetch(reply, run) {
  const real = globalThis.fetch, asked = [];
  globalThis.fetch = async url => { asked.push(String(url)); return reply(String(url)); };
  try { return { value: await run(), asked }; } finally { globalThis.fetch = real; }
}

test('the first-half price comes from the right bookmaker list, before and during the match', async () => {
  const ref = n => ({ $ref: 'http://sports.core.api.espn.com/v2/x/' + n + '/propBets?lang=en' });
  const reply = url => answer(url.includes('/propBets') ? { items: url.includes('/200/') ? PLAY : VILLA } : { items: [
    { provider: { name: 'DraftKings' }, overUnder: 2.5, overOdds: -130, underOdds: 100, propBets: ref(100) }, { provider: { name: 'Bet 365' } },
    { provider: { name: 'DraftKings - Live Odds' }, overUnder: 1.5, overOdds: -145, underOdds: 101, propBets: ref(200) }] });
  const line = { line: 2.5, over: 1.77, under: 2 };
  const before = await withFetch(reply, () => getFirstHalfPrice('1'));
  assert.deepEqual(before.value, { over: 1.36, under: 2.93, goalsLine: line });
  assert.match(before.asked[1], /^https:.*limit=300/);
  assert.deepEqual((await withFetch(reply, () => getFirstHalfPrice('1', { live: true }))).value, { over: 2.64, under: 1.4, goalsLine: line }, 'live price, full-match line from before kick-off');
  const elsewhere = await withFetch(() => answer({ items: [{ provider: { name: 'DraftKings' }, propBets: { $ref: 'http://example.com/x' } }] }), () => getFirstHalfPrice('1'));
  assert.deepEqual([elsewhere.value, elsewhere.asked.length], [null, 1], 'follows links to ESPN only');
});

test('the match list carries the minute, score and shots of a first half, and results the first goal', async () => {
  const side = (homeAway, score, shots) => ({ homeAway, score: String(score), team: { id: homeAway, name: homeAway }, statistics: [{ name: 'shotsOnTarget', displayValue: String(shots) }, { name: 'totalShots', displayValue: '4' }, { name: 'wonCorners', displayValue: '1' }] });
  const event = (id, name, state, sides, details = []) => ({ id, uid: 's:600~l:700~e:' + id, date: new Date().toISOString(), status: { displayClock: "22'", period: 1, type: { name, state, completed: state === 'post' } }, competitions: [{ competitors: sides, details }] });
  const goal = minute => ({ scoringPlay: true, clock: { displayValue: minute } });
  const events = [event('1', 'STATUS_FIRST_HALF', 'in', [side('home', 0, 2), side('away', 0, 1)]), event('2', 'STATUS_SCHEDULED', 'pre', [side('home', 0, 0), side('away', 0, 0)]),
    event('3', 'STATUS_FULL_TIME', 'post', [side('home', 1, 2), side('away', 1, 1)], [goal("45'+2'"), goal("14'")]), event('4', 'STATUS_FULL_TIME', 'post', [side('home', 0, 2), side('away', 0, 1)]), event('5', 'STATUS_FULL_TIME', 'post', [side('home', 1, 2), side('away', 0, 1)])];
  const { value: matches } = await withFetch(() => answer({ events }), () => getMatches({ force: true }));
  assert.deepEqual(matches.find(m => m.id === '1').live, { minute: 22, home: 0, away: 0, onTarget: 3, shots: 8, corners: 2 });
  assert.equal('live' in matches.find(m => m.id === '2'), false);
  const { value: { results } } = await withFetch(() => answer({ events }), () => getResults(['20261226']));
  assert.deepEqual(['3', '4', '5'].map(id => results[id].firstGoal), [14, null, undefined]);
});

test('ESPN is asked little: once in 40 minutes per match, only when it could be a bet, and not again after a refusal', async () => {
  const state = {}, asked = [], line = { line: 2.5, over: 1.5, under: 2.6 };
  const get = async (id, { live }) => { asked.push(id + (live ? ' live' : '')); return id === 'none' ? null : { over: 1.26, under: 3.6, goalsLine: line }; };
  const dull = match('dull', 30); dull.bookmakers[0].markets[0].outcomes[0].price = 2.4; dull.bookmakers[0].markets[0].outcomes[1].price = 1.55;
  const games = [match('a', 30), match('none', 40), match('mine', 50), match('far', 300), dull, playing('p'), playing('early', { minute: 5 })], taken = key => new Set(key === 'earlyGoal' ? ['mine'] : []);
  const first = await firstHalfPrices(state, games, { now: NOW, get, taken });
  assert.deepEqual(asked.sort(), ['a', 'none', 'p live']);
  assert.deepEqual([[...first.early.keys()], [...first.live.keys()]], [['a'], ['p']]);
  assert.ok(first.early.get('a').goals > 3.2);
  asked.length = 0;
  const again = await firstHalfPrices(JSON.parse(JSON.stringify(state)), games.slice(0, 5), { now: NOW + 15 * MIN, get, taken });
  assert.deepEqual([asked, [...again.early.keys()]], [[], ['a']], 'remembered between passes');
  asked.length = 0;
  await firstHalfPrices({}, [...Array.from({ length: 60 }, (_, i) => match('s' + i, 30)), ...Array.from({ length: 5 }, (_, i) => playing('l' + i))], { now: NOW, get });
  assert.deepEqual([asked.length, asked.filter(a => a.endsWith('live')).length], [50, 5], 'at most 50 matches a pass, live ones first');
  const crowd = Array.from({ length: 30 }, (_, i) => match('c' + i, 30));
  let calls = 0;
  const refused = await firstHalfPrices({}, crowd, { now: NOW, get: async () => { calls++; throw new Error('HTTP 403'); } });
  assert.ok(calls <= 4 && refused.early.size === 0, 'stops at once: ' + calls);
});
