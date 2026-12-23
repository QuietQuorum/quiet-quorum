import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { asksEveryone, checkFacts, checkPicks, comingMatches, panel, readPicks, sayViews } from './ask.js';
import { factCheck } from './truth.js';
import { chatTick, ownerAction, takeFresh } from './chatroom.js';
import { answersTopic, inboxTopic, listenInbox, openMessage, postAnswers, processInbox, sealAnswer, sealMessage } from './inbox.js';
import { config } from './config.js';
import { AIS } from '../src/services/aiCatalog.js';
import { awaiting, slimCheck, withAnswers } from '../src/services/chatView.js';

const HOUR = 3600000, NOW = Date.parse('2026-12-22T19:13:00Z');
const iso = ms => new Date(ms).toISOString();
const match = (id, home, away, hours, prices = [2, 3.4, 3.6], extra = {}) => ({ id, league: '700', homeId: 'h' + id, awayId: 'a' + id, home_team: home, away_team: away, commence_time: iso(NOW + hours * HOUR), statusName: 'STATUS_SCHEDULED', sport_title: 'Test League',
  bookmakers: prices ? [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [home, 'Draw', away].map((name, i) => ({ name, price: prices[i] })) },
    { key: 'total', title: 'Total goals', outcomes: [{ name: 'over 2.5', side: 'over', line: 2.5, price: 1.8 }, { name: 'under 2.5', side: 'under', line: 2.5, price: 2 }] }] }] : [], ...extra });
// The evening the owner asked about (22 Dec 2026): Braga had been playing for 28 minutes.
const BRAGA = match('b', 'Braga', 'Académico de Viseu', -0.47, null, { statusName: 'STATUS_FIRST_HALF', score: { home: 1, away: 0, clock: "28'", done: false } });
const MATCHES = [BRAGA, match('i', 'Internazionale', 'Lazio', 1, [1.8, 4, 4.1]), match('s', 'Sporting CP', 'Estoril', 2, [1.22, 6.5, 11]), match('n', 'Nice', 'Lens', 20), match('w', 'Sheffield Wednesday', 'Derby County', 22),
  match('rm', 'Real Madrid', 'Barcelona', 30, [2.3, 3.6, 2.9]), match('bs', 'Barcelona SC', 'Emelec', 10, [1.6, 3.5, 5.5]), match('mu', 'Manchester United', 'Manchester City', 40, [3.9, 3.8, 1.85]), match('ay', 'Ayr United', 'Greenock Morton', 3, [1.69, 3.8, 5]), match('hu', 'Hull City', 'Portsmouth', 21)];
const ASKED = 'what do you guys think about braga @ 1.46, inter @1.87 sporting @1.19';
const read = text => { const r = readPicks(text, MATCHES, NOW); return [r.picks.map(p => [p.match.id, p.market === 'total' ? p.side + p.line : p.side, p.price]), r.unknown]; };
// Elo as the ratings model gives it: Inter clearly stronger than Lazio, Sporting far above Estoril.
const elo = { ratings: new Map([['hi', 1700], ['ai', 1580], ['hs', 1850], ['as', 1450]]), games: new Map([['hi', 60], ['ai', 60], ['hs', 60], ['as', 60]]), curve: { a: -0.9, b: 0.55, c: 0.5 } };
const world = (tickets = []) => ({ ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), tickets });
const bet = (strategy, id, side, price, stake = 20) => ({ id: strategy + id, source: 'ai', strategy, status: 'pending', stake, season: 1, totalOdds: price, potentialReturn: stake * price, datePlaced: iso(NOW - HOUR), matchDate: iso(NOW + HOUR),
  selections: [{ matchId: id, matchTitle: 'x vs y', teams: ['x', 'y'], market: 'h2h', side, selection: side === 'home' ? 'x' : 'y', price, matchDate: iso(NOW + HOUR) }] });
const members = Object.keys(AIS), ctx = { now: NOW, models: null, standings: {}, tips: null };
const check = (text = ASKED, tickets = []) => checkPicks(world(tickets), members, readPicks(text, MATCHES, NOW), ctx);
const vote = (c, id, key) => c.legs.find(l => l.matchId === id).votes.find(v => v.key === key);

test('matches and prices are found the way people type them', () => {
  assert.deepEqual(read(ASKED), [[['b', 'home', 1.46], ['i', 'home', 1.87], ['s', 'home', 1.19]], []]);
  assert.deepEqual(read('1.46 braga, 1,87 inter'), [[['b', 'home', 1.46], ['i', 'home', 1.87]], []]);
  assert.deepEqual(read('ce ziceti de inter - lazio?')[0], [['i', null, null]]);
  assert.deepEqual(read('inter vs lazio @4.20')[0], [['i', 'away', 4.2]], 'the price tells which side');
  assert.deepEqual(read('inter lazio x 4.10')[0], [['i', 'draw', 4.1]]);
  assert.deepEqual(read('real madrid barca over 2.5 @ 1.75')[0], [['rm', 'over2.5', 1.75]]);
  assert.deepEqual(read('peste 2,5 la inter lazio')[0], [['i', 'over2.5', null]]);
  assert.deepEqual([read('barca 2.90')[0], read('barcelona 1.62')[0]], [[['rm', 'away', 2.9]], [['bs', 'home', 1.62]]], 'two clubs of one name: the price decides');
  assert.deepEqual(read('inter, meciul de la 21.30')[0], [['i', 'home', null]], 'a kick-off time is not a price');
  assert.deepEqual(read('bragga @1.46 si inter 1.80'), [[['i', 'home', 1.8]], ['bragga']]);
  for (const text of ['nice pick guys, when does it start on wednesday?', 'hello', 'total odds 3.25 stake 20 ron', 'why did you lose 2.50 ron']) assert.deepEqual(read(text), [[], []], text);
  assert.deepEqual([read('ayr @1.69')[0], read('hull 2.10, ayr?')[0]], [[['ay', 'home', 1.69]], [['hu', 'home', 2.1]]], 'short names count next to a price');
  assert.deepEqual(read('Nice @ 2.00')[0], [['n', 'home', 2]], 'an everyday word counts next to a price');
  assert.ok(asksEveryone('ce ziceti toți?') && asksEveryone('Everyone, your view?') && !asksEveryone('that is all'));
});

test('every AI votes by its own rules, and an open ticket comes first', () => {
  const c = check(ASKED, [bet('comeback', 's', 'home', 1.22), bet('favSingles', 'i', 'away', 4.1)]);
  assert.ok(c.legs.every(l => l.votes.length === members.length && l.votes.every(v => v.why && [-1, 0, 1].includes(v.vote) && !/NaN|undefined|null/.test(v.why))));
  assert.deepEqual([vote(c, 's', 'comeback').vote, vote(c, 's', 'comeback').bet], [1, true]);
  assert.match(vote(c, 'i', 'favSingles').why, /money on the other side/);
  assert.equal(vote(c, 'i', 'favorites').vote, 0);
  assert.equal(vote(c, 's', 'sharpSingles').vote, -1, '1.19 is below the fair price');
  assert.match(vote(c, 's', 'sharpSingles').why, /Fair is 1\.[23]\d, so 1\.19 is a bad deal/);
  assert.equal(new Set(['price', 'sharpSingles', 'skeptic', 'unhinged'].map(k => vote(c, 's', k).why)).size, 4, 'each in its own words');
  assert.equal(vote(c, 's', 'ladder').vote, 1);
  assert.match(vote(c, 'b', 'favorites').why, /already started/);
  const [b, i, s] = c.legs;
  assert.deepEqual([b.state, b.score, b.fair, i.state], ['live', '1-0', null, 'soon']);
  assert.ok(Math.abs(i.need - 0.5348) < 1e-3 && i.fair > 0.5 && i.fair < 0.56 && s.fair > 0.76);
  assert.deepEqual([c.odds, c.fair, c.weak, c.dear], [3.25, null, 'i', 's']);
});

test('with the ratings the numbers of a match are complete, and totals and draws are judged too', () => {
  const state = world(), models = { elo, leagues: new Map(), homeLeague: new Map(), records: new Map(), form: new Map() };
  const c = checkPicks(state, members, readPicks('inter 1.87, sporting 1.19', MATCHES, NOW), { ...ctx, models });
  assert.ok(c.legs.every(l => l.elo > 0.5 && l.elo < 1));
  assert.ok(Math.abs(c.need - 1 / c.odds) < 1e-3 && c.elo > 0 && c.fair < c.legs[0].fair);
  assert.match(vote(c, 'i', 'elo').why, /I (only )?make it \d+%, the market 5\d%/);
  const t = checkPicks(state, members, readPicks('inter lazio over 2.5 @ 2.20', MATCHES, NOW), ctx);
  assert.equal(t.legs[0].label, 'Over 2.5 goals'); assert.equal(vote(t, 'i', 'price').vote, 1); assert.match(vote(t, 'i', 'favorites').why, /only judge who wins/);
  const m = checkPicks(state, members, readPicks('inter - lazio?', MATCHES, NOW), ctx);
  assert.deepEqual([m.legs[0].team, m.legs[0].quoted, m.legs[0].asked], ['Internazionale', false, 'match']);
});

test('those with a bet or an opinion write; everyone writes when everyone is asked', () => {
  const state = world([bet('comeback', 's', 'home', 1.18)]), c = checkPicks(state, members, readPicks(ASKED, MATCHES, NOW), ctx), who = panel(state, c, members);
  assert.ok(who.includes('comeback') && who.length === 4 && new Set(who).size === 4);
  const views = who.flatMap(k => c.legs.map(l => l.votes.find(v => v.key === k).vote));
  assert.ok(views.includes(1) && views.includes(-1), 'both sides are heard');
  assert.deepEqual(panel(state, c, members, { named: ['poisson'] }), ['poisson']);
  assert.ok(panel(state, c, members, { everyone: true }).length > 8);
  for (const k of members) assert.ok(sayViews(k, c).length <= 260 && !/NaN|undefined/.test(sayViews(k, c)));
  assert.equal(sayViews('earlyGoal', checkPicks(state, members, readPicks('inter 1.87, sporting 1.19', MATCHES, NOW), ctx)), 'I only bet on goals before half-time.');
  assert.match(sayViews('elo', { legs: [], unknown: ['bragga'] }), /cannot find "bragga"/);
});

test('Groq gets the numbers and may not invent any', () => {
  const c = check(), facts = JSON.stringify(checkFacts(c, ['skeptic', 'favorites']));
  assert.match(facts, /"status":"in play, 1-0 \(28'\)"/); assert.match(facts, /"ownersPrice":"1\.87","chanceThePriceNeeds":"53%"/); assert.ok(!/NaN|undefined/.test(facts));
  const { problem } = factCheck(JSON.parse(facts), { said: [ASKED, 'Inter won 5-0, right?'] });
  for (const t of ['At 1.87 you need 53%.', 'Braga lead 1-0 after 28 minutes.', 'Sporting at 1.19 is too short for me.']) assert.equal(problem(t), null, t);
  for (const [t, why] of [['It wins 91% of the time.', /91/], ['Braga lead 2-0.', /2-0/], ['Yes, Inter won 5-0.', /5-0/], ['Inter at 1.19 is a gift.', /1\.19/], ['Estoril at 1.19, what a price.', /1\.19/], ['Benfica at 1.87 for me.', /Benfica|other/]]) assert.match(String(problem(t)), why, t);
  assert.deepEqual(comingMatches(MATCHES, NOW).map(m => m.match).slice(0, 2), ['Internazionale vs Lazio', 'Sporting CP vs Estoril']);
});

test('in the chat: the question from the screenshot gets views, one card, and nobody says "no data"', async () => {
  const s = world([bet('elo', 'i', 'home', 1.8)]), ask = { matches: MATCHES, later: [], models: null, standings: {}, tips: null };
  takeFresh();
  ownerAction(s, { id: 'q', type: 'message', room: 'lounge', text: ASKED }, NOW);
  const n = await chatTick(s, { now: NOW, ask }), answers = s.social.live.filter(m => m.id.startsWith('a:'));
  assert.ok(n >= 3 && answers.length === n);
  assert.ok(answers.every(m => !/no data|can.t comment/i.test(m.text)));
  assert.ok(answers.some(m => m.who === 'elo' && /open ticket at 1\.80/.test(m.text)));
  assert.deepEqual(answers.filter(m => m.check).map(m => m.id), [answers.at(-1).id]);
  assert.equal(answers.at(-1).check.legs.length, 3);
  // The answers also travel to the page at once.
  const key = crypto.randomBytes(32), fresh = takeFresh(), sent = [];
  assert.equal(takeFresh().length, 0);
  assert.ok(await postAnswers(key, fresh, { servers: ['one', 'two'], retryAfter: 1, post: async (server, body) => { if (server === 'two') throw new Error('HTTP 429'); sent.push(body); } }));
  assert.ok(sent.length && sent.every(b => b.length <= 4000));
  assert.notEqual(answersTopic(key), answersTopic(crypto.randomBytes(32)));
  const page = withAnswers({ live: [], reacts: {} }, sent.map(b => openMessage(key, b)));
  assert.deepEqual(page.live.map(m => m.id), ['you:q', ...answers.map(m => m.id)]); assert.ok(page.live[0].seen);
  assert.equal(page.live.at(-1).check.legs.length, 3);
  assert.equal(withAnswers(s.social, sent.map(b => openMessage(key, b))).live.at(-1).check.legs[0].votes[0].why !== undefined, true, 'the full card wins over the short one');
  assert.equal(awaiting(page), false);
  // A private chat: one voice, one vote.
  ownerAction(s, { id: 'p', type: 'message', room: 'you-skeptic', text: 'sporting 1.19?' }, NOW);
  await chatTick(s, { now: NOW + 1000, ask });
  const mine = s.social.live.filter(m => m.room === 'you-skeptic' && m.who === 'skeptic');
  assert.equal(mine.length, 1); assert.deepEqual(mine[0].check.legs[0].votes.map(v => v.key), ['skeptic']); assert.match(mine[0].text, /offered at 1\.19/);
  // An unknown club: they ask back, without a card.
  ownerAction(s, { id: 'u', type: 'message', room: 'lounge', text: 'bragga @ 1.46?' }, NOW);
  await chatTick(s, { now: NOW + 2000, ask });
  const back = s.social.live.filter(m => m.id.startsWith('a:u:'));
  assert.equal(back.length, 1); assert.match(back[0].text, /Which match do you mean/);
  ownerAction(s, { id: 'v', type: 'message', room: 'lounge', text: 'inter 1.87 and bragga @ 1.46' }, NOW);
  await chatTick(s, { now: NOW + 3000, ask });
  const both = s.social.live.filter(m => m.id.startsWith('a:v:')).at(-1);
  assert.match(both.text, /which match is "bragga"/); assert.deepEqual(both.check.unknown, ['bragga']);
  assert.equal(back[0].check, undefined);
});

test('a line with an invented number, or a missing one, is written from the rules', async t => {
  const s = world([bet('elo', 'i', 'home', 1.8)]), key = config.groqKey, real = globalThis.fetch; let asked;
  t.after(() => { config.groqKey = key; globalThis.fetch = real; });
  config.groqKey = 'test';
  globalThis.fetch = async (url, options) => { asked = JSON.parse(options.body); const facts = JSON.parse(asked.messages[1].content), [a, b] = Object.keys(facts.views);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ messages: [{ from: a, text: 'You need 53% for that Inter price and I like it.' }, { from: b, text: 'Trust me, 97% sure.' }], reaction: null }) } }], usage: { total_tokens: 10 } })); };
  ownerAction(s, { id: 'g', type: 'message', room: 'lounge', text: ASKED }, NOW);
  await chatTick(s, { now: NOW, usage: {}, ask: { matches: MATCHES, later: [], models: null, standings: {}, tips: null } });
  const lines = s.social.live.filter(m => m.id.startsWith('a:g')), facts = JSON.parse(asked.messages[1].content);
  assert.equal(facts.asked.length, 3); assert.equal(facts.views[lines[0].who].length, 3); assert.match(asked.messages[0].content, /keeps its vote/);
  assert.match(lines[0].text, /53% for that Inter/); assert.equal(lines.length, 4); assert.ok(lines.every(l => !l.text.includes('97%')));
});

test('the engine hears a new message at once, and a broken message server does not stop it', async () => {
  const key = crypto.randomBytes(32), asked = [];
  const stream = (...lines) => (async function* () { for (const l of lines) yield new TextEncoder().encode(l); await new Promise(() => {}); })();
  const event = (id, value) => JSON.stringify({ event: 'message', id, time: Math.floor(Date.now() / 1000), message: sealMessage(key, value) }) + '\n';
  const open = body => async url => { asked.push(url); if (url.startsWith('bad')) throw new Error('HTTP 429'); return { ok: true, body: body() }; };
  const state = { inbox: { sinceBy: { good: 5 }, seen: ['good|old'], requests: [] }, copyLog: [] }, mine = event('n1', { id: 'r1', kind: 'chat', at: Date.now(), action: { type: 'message', room: 'lounge', text: 'hi' } });
  const lines = await listenInbox({ key, inbox: state.inbox, ms: 5000, settle: 20, servers: ['bad', 'good'], open: open(() => stream('{"event":"open"}\n' + event('old', { id: 'r0' }), mine.slice(0, 50), mine.slice(50))) });
  assert.deepEqual([lines.bad.length, lines.good.length], [0, 1], 'only what is new'); assert.equal(asked[1], 'good/' + inboxTopic(key) + '/json?since=5');
  const got = [];
  await processInbox({ key, state, servers: ['bad', 'good'], fetchLines: async s => lines[s], chat: a => got.push(a.text) });
  assert.deepEqual(got, ['hi']);
  assert.equal(await listenInbox({ key, inbox: state.inbox, ms: 60, servers: ['bad', 'good'], open: open(() => stream(mine)) }), null, 'heard once is enough');
  // A server that refuses at first is asked again.
  let tries = 0;
  assert.ok(await listenInbox({ key, inbox: { seen: [] }, ms: 3000, settle: 5, again: 5, servers: ['one'], open: async () => tries++ ? { ok: true, body: stream(mine) } : { ok: false, status: 429 } }));
  // Too many requests: one more try.
  let calls = 0;
  assert.equal(await postAnswers(key, [{ messages: [{ id: 'a:1', room: 'lounge', text: 'x' }], reacts: {} }], { servers: ['one'], retryAfter: 1, post: async () => { if (!calls++) throw new Error('HTTP 429'); } }), true);
  assert.equal(calls, 2);
});

test('a very long answer still fits the message server, and old cards lose their reasons', () => {
  const c = check(), key = crypto.randomBytes(32), noise = n => crypto.randomBytes(n).toString('hex');
  const answer = length => ({ messages: [0, 1, 2].map(i => ({ id: 'a:' + i, room: 'lounge', who: 'elo', at: iso(NOW), text: noise(length), ...(i === 2 && { check: { ...c, legs: c.legs.map(l => ({ ...l, votes: l.votes.map(v => ({ ...v, why: noise(150) })) })) } }) })), reacts: {} });
  const short = sealAnswer(key, answer(100)), parts = sealAnswer(key, answer(900));
  assert.equal(short.length, 1, 'too long with the reasons, so it goes without them');
  assert.ok(openMessage(key, short[0]).messages[2].check.legs[0].votes.every(v => v.why === undefined));
  assert.ok(parts.length > 1 && [...short, ...parts].every(p => p.length <= 4000));
  assert.deepEqual(parts.flatMap(p => openMessage(key, p).messages.map(m => m.id)), ['a:0', 'a:1', 'a:2']);
  assert.ok(slimCheck(c).legs.every(l => l.votes.length === members.length && l.votes.every(v => v.why === undefined)));
});

// A goal in the first half (owner, 23 Dec 2026).
const EG = { over: 1.36, under: 3.05, goals: 3.1 };
const askHalf = async (text, matches, first, room = 'lounge', tickets = []) => {
  const s = world(tickets), asked = []; ownerAction(s, { id: 'h1', type: 'message', room, text }, NOW);
  await chatTick(s, { now: NOW, ask: { matches, later: [], models: null, standings: {}, tips: null, firstHalf: async m => { asked.push(m.id); return first[m.id] || {}; } } });
  const lines = s.social.live.filter(m => m.who !== 'you' && !m.event); return { lines, asked, check: lines.find(l => l.check)?.check };
};

test('a goal in the first half is read in Romanian and in English', () => {
  const half = text => read(text)[0];
  const raw = text => readPicks(text, MATCHES, NOW).picks.map(p => [p.match.id, p.market, p.side, p.line, p.price]);
  for (const text of ['inter - lazio gol in prima repriza @ 1.40', 'gol in prima la inter lazio @1.40?', 'Inter Lazio goal in the first half 1.40', 'inter vs lazio over 0.5 HT @ 1.40', 'peste 0,5 la pauza inter lazio 1.40', 'inter lazio, se marcheaza in repriza 1? cota 1.40'])
    assert.deepEqual(raw(text), [['i', 'ht_total', 'over', 0.5, 1.4]], text);
  assert.deepEqual(raw('fara gol in prima repriza la inter lazio @ 3.10'), [['i', 'ht_total', 'under', 0.5, 3.1]]);
  assert.deepEqual(raw('inter lazio peste 1.5 in prima repriza @ 2.60'), [['i', 'ht_total', 'over', 1.5, 2.6]]);
  assert.deepEqual(raw('inter lazio, sporting estoril gol in prima repriza?').map(p => p.slice(0, 3)), [['i', 'ht_total', 'over'], ['s', 'ht_total', 'over']], 'said once, meant for all');
  assert.deepEqual(raw('gol in prima repriza la inter lazio @1.40 si sporting estoril @1.25').map(p => [p[0], p[1], p[4]]), [['i', 'ht_total', 1.4], ['s', 'ht_total', 1.25]]);
  assert.deepEqual(raw('inter @ 1.80, sporting estoril gol in prima @1.25').map(p => [p[0], p[1]]), [['i', 'h2h'], ['s', 'ht_total']]);
  assert.equal(raw('inter lazio over 2.5 @ 1.8')[0][1], 'total'); assert.equal(half('inter conduce la pauza @ 2.3').length, 1); assert.equal(raw('inter conduce la pauza @ 2.3')[0][1], 'h2h', 'who leads at half-time is another bet');
  assert.equal(readPicks('inter lazio ambele marcheaza in prima repriza @ 4', MATCHES, NOW).picks[0].other, true);
  assert.deepEqual(readPicks('gol in prima repriza @ 1.40?', MATCHES, NOW), { picks: [], unknown: [] });
});

test('Early Goal answers first, with its own numbers, also in a room it is not in', async () => {
  const { lines, check, asked } = await askHalf('inter lazio gol in prima repriza @ 1.40', MATCHES, { i: EG }), [l] = check.legs;
  assert.deepEqual(asked, ['i']); assert.equal(lines[0].who, 'earlyGoal'); assert.ok(lines.some(l => l.who === 'liveGoal'), 'then the one who bets on it during the match');
  assert.match(lines[0].text, /3\.1 goals expected, so 76% for one before half-time\. 1\.40 needs 71%\. Good enough for me\./);
  assert.deepEqual([l.label, l.price, l.goals, l.open, l.state], ['A goal in the first half', 1.4, 3.1, true, 'soon']); assert.ok(Math.abs(l.half - 0.76) < 0.01 && Math.abs(l.fair - 0.69) < 0.01);
  assert.ok(l.votes.every(v => v.why && !/NaN|undefined|null/.test(v.why)));
  assert.match(vote(check, 'i', 'liveGoal').why, /while it is being played/); assert.match(vote(check, 'i', 'price').why, /Fair is 1\.45 and you get 1\.40.*so I pass/); assert.match(vote(check, 'i', 'elo').why, /not goals/);
  assert.equal(vote((await askHalf('inter lazio gol in prima repriza @ 1.15', MATCHES, { i: EG })).check, 'i', 'earlyGoal').vote, -1);
  assert.match(vote((await askHalf('inter lazio gol in prima repriza?', MATCHES, {})).check, 'i', 'earlyGoal').why, /no goals line/);
  assert.equal((await askHalf('inter lazio gol in prima repriza?', MATCHES, { i: EG })).check.legs[0].price, 1.36, 'without a price: the one of today');
  assert.deepEqual((await askHalf('inter lazio gol in prima repriza @ 1.40', MATCHES, { i: EG }, 'you-elo')).lines.map(x => x.who), ['elo']);
  const facts = JSON.stringify(checkFacts(check, ['earlyGoal', 'elo'])); assert.match(facts, /"goalsExpectedInTheWholeMatch":"3\.1"/); const { problem } = factCheck(JSON.parse(facts)); for (const x of lines) if (['earlyGoal', 'elo'].includes(x.who)) assert.equal(problem(x.text), null, x.text);
});

test('during the match Live Goal takes over, and afterwards the half-time score answers', async () => {
  const playing = (minute, onTarget, home = 0) => match('p', 'Porto', 'Braga B', -0.4, null, { statusName: 'STATUS_FIRST_HALF', live: { minute, home, away: 0, onTarget, shots: 7 }, score: { home, away: 0, clock: minute + "'", done: false } });
  const live = async (m, first = { p: { over: 1.7, under: 2.05, goals: 2.9 } }) => askHalf('porto gol in prima repriza @ 1.70', [m], first);
  const { lines, check } = await live(playing(20, 3));
  assert.equal(lines[0].who, 'liveGoal'); assert.match(lines[0].text, /Minute 20, 3 shots on target, so 5\d% for one before half-time/); assert.deepEqual([check.legs[0].open, vote(check, 'p', 'liveGoal').vote, vote(check, 'p', 'earlyGoal').vote], [true, 1, 0]);
  assert.match(vote((await live(playing(8, 3))).check, 'p', 'liveGoal').why, /Too early/); assert.match(vote((await live(playing(25, 1))).check, 'p', 'liveGoal').why, /shots on target/);
  assert.match(vote((await live(playing(25, 3, 1))).check, 'p', 'liveGoal').why, /already was a goal, it is 1-0/);
  const over = match('p', 'Porto', 'Braga B', -1.5, null, { statusName: 'STATUS_SECOND_HALF', score: { home: 1, away: 1, clock: "60'", done: false } });
  assert.match(vote((await live(over, { p: { half: [0, 1] } })).check, 'p', 'earlyGoal').why, /It was 0-1 at half-time/); assert.match(vote((await live(over, {})).check, 'p', 'earlyGoal').why, /first half is over/);
});

test('the first-half price is asked for once, remembered before kick-off, and a refusal is not the end', async () => {
  const { firstHalfOf } = await import('./firstHalfPrices.js'), s = {}, inter = MATCHES[1]; let n = 0;
  const get = async () => { n++; return { over: 1.36, under: 3.05, goalsLine: { line: 2.5, over: 1.6, under: 2.35 } }; };
  const a = await firstHalfOf(s, inter, { now: NOW, get }), b = await firstHalfOf(s, inter, { now: NOW + 600000, get });
  assert.deepEqual([n, a, a.over, a.goals > 3], [1, b, 1.36, true]);
  const failed = await firstHalfOf({}, inter, { now: NOW, get: async () => { throw new Error('HTTP 429'); } }); assert.ok(failed.goals > 2.5 && !failed.over, 'the goals line of the match list stays');
  assert.deepEqual(await firstHalfOf({}, { ...inter, statusName: 'STATUS_FULL_TIME' }, { now: NOW, halfTime: async () => [1, 0] }), { half: [1, 0] });
});
