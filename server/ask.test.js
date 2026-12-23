import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { asksEveryone, checkFacts, checkPicks, comingMatches, panel, readPicks, sayViews, truthful } from './ask.js';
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
  assert.ok(truthful('At 1.87 you need 53%.', facts)); assert.ok(!truthful('It wins 91% of the time.', facts)); assert.ok(truthful('Three reasons, 2 of them bad.', facts));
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
