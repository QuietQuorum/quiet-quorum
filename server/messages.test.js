import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestCombo, composeMessage, messageResults, messagesOf, messageText, sentRecord, MESSAGE } from './messages.js';
import { activeAdvice, activeTeachers, school, teacherRecord, coach, lessonsFrom, rationmeal, rulesFrom, teach } from './ai/rationmeal.js';
import { COUNCIL_KEYS, AIS } from '../src/services/aiCatalog.js';

const H = 3600000, NOW = Date.parse('2026-12-12T07:30:00Z');
const members = ['favorites', 'favSingles', 'sharpSingles', 'skeptic', 'elo', 'poisson', 'reborn'].map(key => ({ key, weight: 1, muted: null }));
const pick = (id, price, hours, votes, extra = {}) => ({ id, matchId: 'm' + id, title: 'Home' + id + ' vs Away' + id, competition: 'Serie A', kickoff: new Date(NOW + hours * H).toISOString(),
  side: 'home', selection: 'Home' + id, price, bookmaker: 'Book', chance: 1 / price, fair: 1 / price - 0.02, verdict: 'back',
  opinions: Object.entries(votes).map(([key, vote]) => ({ key, vote, why: key + (vote > 0 ? ' likes it' : ' does not'), weight: 1 })), result: null, ...extra });
const backers = { favorites: 1, favSingles: 1, sharpSingles: 1, reborn: 1 };

test('RATIONMEAL listens but never votes in the council', () => {
  assert.ok(AIS.rationmeal);
  assert.ok(!COUNCIL_KEYS.includes('rationmeal'));
});

test('the message is the best 1-3 favourites at odds 2 to 3', () => {
  const combo = bestCombo([{ price: 1.5, chance: 0.68 }, { price: 1.6, chance: 0.64 }, { price: 1.3, chance: 0.78 }, { price: 1.4, chance: 0.72 }]);
  const odds = combo.reduce((x, l) => x * l.price, 1);
  assert.ok(combo.length <= 3 && odds >= 2 && odds <= 3);
  assert.equal(bestCombo([{ price: 1.2, chance: 0.8 }]), null);
});

test('the council sends a message it backs, once a sitting, and follows it to the end', () => {
  const state = { daily: { meetings: [] } };
  const meeting = { day: '2026-12-12', members, picks: [pick('1', 1.5, 9, backers), pick('2', 1.55, 11, backers), pick('3', 1.3, 1, backers), pick('4', 3.1, 10, backers)] };
  state.daily.meetings.unshift(meeting);
  const m = composeMessage(state, meeting, { now: NOW });
  assert.equal(m.verdict, 'sent');
  assert.deepEqual(m.legs.map(l => l.pickId), ['1', '2'], 'not the match in an hour, not the underdog');
  assert.ok(m.odds >= MESSAGE.minOdds && m.odds <= MESSAGE.maxOdds);
  assert.equal(m.debate[0].who, 'chair');
  assert.match(messageText(m), /Home1 to win/);
  assert.equal(composeMessage(state, meeting, { now: NOW }), null, 'one a day');
  meeting.picks[0].result = { won: true, score: '2–0' };
  messageResults(state, NOW + 20 * H);
  assert.equal(m.result, null, 'waits for every match');
  meeting.picks[1].result = { won: false, score: '1–1' };
  messageResults(state, NOW + 20 * H);
  assert.equal(m.result.status, 'lost');
  assert.deepEqual(m.scores, ['2–0', '1–1']);
});

test('the win rate counts sent bets only, outlives the messages and is quoted in the next debate and on the phone', () => {
  const state = { daily: { meetings: [] } }, at = new Date(NOW).toISOString();
  assert.equal(sentRecord(state), null);
  const old = (id, verdict, status, odds) => ({ id, day: id, verdict, odds, chance: 0.45, legs: [], result: { status, odds, at } });
  messagesOf(state).push(old('a', 'sent', 'won', 2.4), old('b', 'sent', 'lost', 2.6), old('c', 'sent', 'void', 2.2), old('d', 'held', 'won', 2.5));
  const r = sentRecord(state);
  assert.deepEqual([r.n, r.won, r.rate, r.expected, r.needed, r.units], [2, 1, 0.5, 0.9, 0.4, 0.4]);
  state.daily.messages = [];
  assert.equal(sentRecord(state).n, 2, 'still there when the messages are gone');
  const meeting = { day: 'z', members, picks: [pick('1', 1.5, 9, backers), pick('2', 1.55, 11, backers)] };
  const m = composeMessage(state, meeting, { now: NOW });
  assert.ok(m.debate.at(-2).text.includes('1 of 2 won (50%)')); assert.match(m.debate.at(-1).text, /Sent\./);
  assert.match(messageText(m, r), /so far: 1 of 2 won/); assert.doesNotMatch(messageText(m), /so far/);
});

test('doubts hold a message back; nothing usable means silence', () => {
  const state = { daily: { meetings: [] } };
  const against = { favorites: 1, favSingles: 1, sharpSingles: 1, skeptic: -1, elo: -1, poisson: -1, reborn: -1 };
  const held = composeMessage(state, { day: 'a', members, picks: [pick('1', 1.5, 9, against), pick('2', 1.55, 11, against)] }, { now: NOW });
  assert.equal(held.verdict, 'held');
  assert.ok(held.debate.some(l => l.mood === 'against'));
  const silent = composeMessage(state, { day: 'b', members, picks: [pick('5', 1.2, 9, backers)] }, { now: NOW });
  assert.equal(silent.verdict, 'silent');
});

test('lessons come from the owner’s tickets and can only make the rules stricter', () => {
  const leg = (price, result, competition = 'Champions League', selection = 'A') => ({ matchId: Math.random() + '', price, competition, selection, market: 'h2h', settled: result, teams: ['A', 'B'] });
  const t = (n, status, odds, legs, extra = {}) => ({ importedFrom: 'superbet', status, stake: 10, totalOdds: odds, potentialReturn: 10 * odds, datePlaced: '2026-12-01T10:00:00Z', selections: legs, ...extra });
  const tickets = [
    ...Array.from({ length: 4 }, (_, i) => t(i, 'lost', 8, Array.from({ length: 5 }, () => leg(1.4, i % 2 ? 'lost' : 'won')))),
    t(9, 'won', 2.5, [leg(1.5, 'won', 'Serie A'), leg(1.65, 'won', 'Serie A')]),
    t(10, 'won', 0.2, [leg(1.3, 'won', 'Serie A')], { cashedOut: true, potentialReturn: 2 }),
  ];
  const lessons = lessonsFrom(tickets);
  const keys = lessons.map(l => l.key);
  for (const k of ['size', 'odds', 'favourites', 'cashout', 'stake']) assert.ok(keys.includes(k), k);
  assert.ok(keys.includes('competition:champions league'), 'short favourites there fell short');
  assert.match(lessons.find(l => l.key === 'cashout').evidence, /1 cash-outs/);
  const rule = rulesFrom([...lessons, { rule: { maxLegs: 9, share: 0.5 } }]);
  assert.equal(rule.maxLegs, 3); assert.equal(rule.share, 0.1);
  const state = { tickets };
  assert.equal(teach(state, NOW), teach(state, NOW + H), 'kept for a week');
});

test('RATIONMEAL bets a sent message at the price now, with a fixed stake, and says why it passes', () => {
  const match = (id, price) => ({ id: 'm' + id, home_team: 'Home' + id, away_team: 'Away' + id, commence_time: new Date(NOW + 9 * H).toISOString(),
    bookmakers: [{ title: 'Book', last_update: new Date(NOW).toISOString(), markets: [{ key: 'h2h', last_update: new Date(NOW).toISOString(),
      outcomes: [{ name: 'Home' + id, price }, { name: 'Draw', price: 4 }, { name: 'Away' + id, price: 6 }] }] }] });
  const legs = ['1', '2'].map(id => ({ pickId: id, matchId: 'm' + id, title: 'Home' + id + ' vs Away' + id, competition: 'Serie A', kickoff: new Date(NOW + 9 * H).toISOString(), side: 'home', selection: 'Home' + id, price: 1.5, chance: 0.66 }));
  const sent = { id: 'x', day: '2026-12-12', at: new Date(NOW).toISOString(), verdict: 'sent', legs, odds: 2.25 };
  const held = { ...sent, id: 'y', verdict: 'held' };
  const wallet = { deposit: 20000, tickets: [] };
  const out = rationmeal(wallet, [match('1', 1.52), match('2', 1.48)], { now: NOW + 15 * 60000, messages: [sent, held], lessons: [] });
  assert.equal(out.length, 1);
  assert.equal(out[0].stake, 20);
  assert.equal(out[0].messageId, 'x');
  assert.equal(out[0].totalOdds, Number((1.52 * 1.48).toFixed(2)));
  assert.equal(sent.rationmeal.decision, 'followed');
  assert.equal(held.rationmeal, undefined);
  const cl = { ...sent, rationmeal: undefined, id: 'z', legs: legs.map(l => ({ ...l, competition: 'UEFA Champions League' })) };
  rationmeal(wallet, [match('1', 1.52), match('2', 1.48)], { now: NOW, messages: [cl], lessons: [{ rule: { avoid: { competition: 'champions league', under: 1.6 } } }] });
  assert.equal(cl.rationmeal.decision, 'passed');
  assert.match(cl.rationmeal.reason, /Lesson learned/);
});

test('after a bad week the council gives RATIONMEAL advice for one week; a good week brings none', () => {
  const MON = Date.parse('2026-12-14T08:00:00Z');
  const leg = (selection, price, settled, extra = {}) => ({ matchId: selection, selection, price, settled, market: 'h2h', competition: 'Premier League', ...extra });
  const t = (status, legs, daysAgo) => ({ strategy: 'rationmeal', status, stake: 10, totalOdds: 2.4, potentialReturn: 24, settledAt: new Date(MON - daysAgo * 86400000).toISOString(), selections: legs });
  const bad = { tickets: [
    t('lost', [leg('A', 1.5, 'won'), leg('B', 1.9, 'lost', { verdict: 'wait' }), leg('C', 1.3, 'won')], 2),
    t('lost', [leg('D', 1.6, 'lost'), leg('E', 1.5, 'won'), leg('F', 1.4, 'won', { competition: 'Serie A' })], 3),
    t('won', [leg('G', 2.4, 'won')], 4),
    t('lost', [leg('H', 1.5, 'lost')], 10),   // the week before: not counted
  ] };
  const session = coach(bad, MON);
  assert.equal(session.settled, 3);
  assert.equal(session.profit, -6);
  const rules = rulesFrom([], session.advice);
  assert.equal(rules.share, 0.05);
  assert.equal(rules.maxLegs, 2);
  assert.equal(rules.maxLegPrice, 1.8);
  assert.equal(rules.onlyBack, true);
  assert.equal(rules.maxOpen, 1);
  assert.ok(rules.avoid.some(a => a.competition === 'premier league'));
  assert.equal(coach(bad, MON + 3600000), null, 'once a week');
  assert.equal(activeAdvice(bad.rationmeal, MON + 6 * 86400000).length, session.advice.length);
  assert.equal(activeAdvice(bad.rationmeal, MON + 8 * 86400000).length, 0, 'gone after a week');
  const good = { tickets: [t('won', [leg('A', 2.4, 'won')], 2), t('lost', [leg('B', 1.5, 'lost')], 3)] };
  assert.equal(coach(good, MON), null);
  assert.deepEqual(good.rationmeal.coaching, []);
});

test('advice makes RATIONMEAL wait out picks that were still waiting for line-ups', () => {
  const m = { id: 'w', day: '2026-12-12', at: new Date(NOW).toISOString(), verdict: 'sent', odds: 2.25,
    legs: [{ pickId: '1', matchId: 'm1', title: 'A vs B', competition: 'Serie A', kickoff: new Date(NOW + 9 * H).toISOString(), side: 'home', selection: 'A', price: 1.5, verdict: 'wait' }] };
  rationmeal({ deposit: 20000, tickets: [] }, [], { now: NOW, messages: [m], advice: [{ rule: { onlyBack: true } }] });
  assert.equal(m.rationmeal.decision, 'passed');
  assert.match(m.rationmeal.reason, /wait/);
});

test('school: the best AIs of the season teach, he listens to them, and a teacher whose lessons cost money is fired', () => {
  const MON = Date.parse('2026-12-14T08:00:00Z'), DAYMS = 86400000;
  const record = (key, won, lost) => ({ key, tickets: [...Array(won)].map(() => ({ status: 'won', stake: 10, potentialReturn: 20 })).concat([...Array(lost)].map(() => ({ status: 'lost', stake: 10, potentialReturn: 20 }))) });
  const rows = [record('sharpSingles', 6, 3), record('favorites', 5, 4), record('elo', 5, 3), record('skeptic', 9, 8), record('slips', 1, 9)];
  const state = { tickets: [] };
  const first = school(state, MON, { rows });
  assert.deepEqual(first.teachers.map(t => t.key), ['sharpSingles', 'elo', 'favorites'], 'in profit, 8+ tickets, best first');
  assert.equal(school(state, MON + 3600000, { rows }), null, 'one class a week');
  const teachers = activeTeachers(state.rationmeal);
  const match = { id: 'm1', home_team: 'A', away_team: 'B', commence_time: new Date(MON + 9 * 3600000).toISOString(),
    bookmakers: [{ title: 'Book', last_update: new Date(MON).toISOString(), markets: [{ key: 'h2h', last_update: new Date(MON).toISOString(), outcomes: [{ name: 'A', price: 2.1 }, { name: 'Draw', price: 3.4 }, { name: 'B', price: 3.4 }] }] }] };
  const msg = (id, votes) => ({ id, day: '2026-12-14', at: new Date(MON).toISOString(), verdict: 'sent', odds: 2.1, chance: 0.45, votes,
    legs: [{ pickId: id, matchId: 'm1', title: 'A vs B', competition: 'Serie A', kickoff: match.commence_time, side: 'home', selection: 'A', price: 2.1, fair: 0.45, verdict: 'back' }] });
  const lonely = msg('x', { elo: 1 });
  rationmeal({ deposit: 20000, tickets: [] }, [match], { now: MON, messages: [lonely], teachers, lessons: [] });
  assert.equal(lonely.rationmeal.decision, 'passed');
  assert.deepEqual(lonely.rationmeal.blockedBy.sort(), ['favorites', 'sharpSingles']);
  const strict = msg('y', { elo: 1, sharpSingles: 1, favorites: 1 });
  rationmeal({ deposit: 20000, tickets: [] }, [match], { now: MON, messages: [strict], teachers, lessons: [] });
  assert.equal(strict.rationmeal.decision, 'passed', 'favorites: nothing above 1.80; sharp: price under fair');
  assert.ok(strict.rationmeal.blockedBy.includes('favorites'));
  // The skipped messages all won: the lessons cost money, so those teachers are fired next Monday.
  const skipped = [lonely, strict, msg('z', {})].map((m, i) => ({ ...m, at: new Date(MON + i).toISOString(), rationmeal: { decision: 'passed', blockedBy: ['favorites'] }, result: { status: 'won', odds: 2.3 } }));
  assert.equal(teacherRecord(skipped, 'favorites', MON + DAYMS).units, 3.9);
  const next = school(state, MON + 7 * DAYMS, { rows, messages: skipped });
  assert.ok(next.fired.some(f => f.key === 'favorites'));
  assert.ok(!next.teachers.some(t => t.key === 'favorites'));
  assert.ok(next.teachers.some(t => t.key === 'skeptic'), 'the next best one steps in');
});

test('school: a report card grades the price against the close, not the score', () => {
  const MON = Date.parse('2026-12-21T08:00:00Z');
  const t = (status, price, close) => ({ strategy: 'rationmeal', status, stake: 10, totalOdds: price, potentialReturn: 10 * price, settledAt: new Date(MON - 2 * 86400000).toISOString(),
    selections: [{ price, closingPrice: close, marketProbability: 0.95 / price }] });
  const state = { tickets: [t('lost', 2.5, 2.3), t('lost', 2.4, 2.2)], rationmeal: { school: [{ week: 'x', teachers: [] }], fired: {} } };
  const entry = school(state, MON, { rows: [] });
  assert.equal(entry.report.grade, 'A', 'lost both, but beat the close by 8-9%');
  assert.equal(entry.report.profit, -20);
  assert.match(entry.note, /no class/);
});

test('RATIONMEAL also plays a small long shot from the morning sitting: 3-6 favourites at odds 5-15, 1% of the wallet, once a sitting', () => {
  const kick = new Date(NOW + 9 * H).toISOString();
  const match = (id, price) => ({ id: 'm' + id, home_team: 'Home' + id, away_team: 'Away' + id, commence_time: kick,
    bookmakers: [{ title: 'Book', last_update: new Date(NOW).toISOString(), markets: [{ key: 'h2h', last_update: new Date(NOW).toISOString(),
      outcomes: [{ name: 'Home' + id, price }, { name: 'Draw', price: 4 }, { name: 'Away' + id, price: 6 }] }] }] });
  const prices = [1.5, 1.6, 1.7, 1.45, 1.55, 2.5];
  const matches = prices.map((p, i) => match(String(i), p));
  const sitting = { day: '2026-12-12', picks: prices.map((p, i) => ({ id: 'p' + i, matchId: 'm' + i, title: 'Home' + i + ' vs Away' + i, competition: 'Serie A', kickoff: kick,
    side: 'home', selection: 'Home' + i, price: p, chance: 0.95 / p, verdict: 'back', opinions: [] })) };
  const wallet = { deposit: 20000, tickets: [] };
  const out = rationmeal(wallet, matches, { now: NOW, messages: [], sitting });
  assert.equal(out.length, 1);
  const bomb = out[0];
  assert.equal(bomb.tier, 'bomb');
  assert.equal(bomb.stake, 2);
  assert.ok(bomb.selections.length >= 3 && bomb.selections.length <= 6);
  assert.ok(bomb.totalOdds >= 5 && bomb.totalOdds <= 15);
  assert.ok(!bomb.selections.some(l => l.price > 2.2), 'no underdog');
  wallet.tickets.push(bomb);
  assert.equal(rationmeal(wallet, matches, { now: NOW, messages: [], sitting }).length, 0, 'once a sitting');
});
