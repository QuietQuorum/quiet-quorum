import test from 'node:test';
import assert from 'node:assert/strict';
import { ladder, ladderAt, LADDERS } from './ladder.js';
import { ASIA, COMEBACK, comeback, comebackChance } from './comeback.js';
import { explainTicket } from '../../src/services/explainTicket.js';
import { secondDivision } from '../../src/services/division.js';

const HOUR = 3600000, NOW = Date.parse('2026-12-22T12:00:00Z');
const match = (id, prices, hours = 5, extra = {}) => ({ id, league: '700', sport_title: 'League', home_team: 'H' + id, away_team: 'A' + id, commence_time: new Date(NOW + hours * HOUR).toISOString(), statusName: 'STATUS_SCHEDULED',
  bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: ['H' + id, 'Draw', 'A' + id].map((name, i) => ({ name, price: prices[i] })) }] }], ...extra });
const wallet = (tickets = []) => ({ deposit: 20000, tickets });
/** Play the open ticket: 'won', 'lost' or 'void'. */
const end = (t, status) => ({ ...t, status });

test('a ladder puts everything on the next step, and starts again after a loss or the last step', () => {
  let tickets = [], now = NOW, sum = 20;
  for (let step = 1; step <= LADDERS.ladder.steps; step++, now += 48 * HOUR) {
    const games = [match('m' + step, [1.25, 6, 12], 5 + (now - NOW) / HOUR), match('x' + step, [2.1, 3.3, 3.6], 5 + (now - NOW) / HOUR)];
    const [t, more] = ladder(wallet(tickets), games, { now, key: 'ladder' });
    assert.equal(more, undefined, 'one ticket at a time');
    assert.deepEqual(t.ladder, { no: 1, step, of: 6 });
    assert.equal(t.stake, sum, 'step ' + step + ' stakes all of it');
    assert.equal(t.selections[0].selection, 'Hm' + step);
    assert.match(explainTicket(t), step < 6 ? /goes on the next step/ : /last step/);
    assert.deepEqual(ladder(wallet([t, ...tickets]), games, { now, key: 'ladder' }), [], 'waits while a ticket is open');
    sum = t.potentialReturn;
    tickets = [end(t, 'won'), ...tickets];
  }
  assert.ok(sum > 76 && sum < 77, '20 x 1.25^6, cut to whole bani at every step: ' + sum);
  assert.deepEqual(ladderAt(tickets, 'ladder'), { no: 2, step: 1, stake: 20, open: false });
  const [next] = ladder(wallet(tickets), [match('n', [1.3, 5, 10], 5 + (now - NOW) / HOUR)], { now, key: 'ladder' });
  assert.equal(next.stake, 20);
  assert.deepEqual(ladderAt([end(next, 'lost'), ...tickets], 'ladder'), { no: 3, step: 1, stake: 20, open: false });
  assert.deepEqual(ladderAt([end(tickets[3], 'void'), ...tickets.slice(4)], 'ladder'), { no: 1, step: 3, stake: tickets[3].stake, open: false }, 'a refunded ticket is not a step');
});

test('the brave ladder needs two favourites; both skip prices out of range, resumed games and far matches', () => {
  const one = match('a', [1.2, 6.5, 13]), two = match('b', [11, 6, 1.25]);
  assert.deepEqual(ladder(wallet(), [one], { now: NOW, key: 'ladderTwo' }), []);
  const [t] = ladder(wallet(), [one, two], { now: NOW, key: 'ladderTwo' });
  assert.deepEqual(t.selections.map(s => s.selection).sort(), ['Ab', 'Ha']);
  assert.equal(t.totalOdds, 1.5);
  assert.equal(t.stake, 20);
  for (const m of [match('c', [1.4, 4.8, 8]), match('d', [1.1, 9, 21]), match('e', [1.25, 6, 12], 5, { resumed: true }), match('f', [1.25, 6, 12], 40)]) assert.deepEqual(ladder(wallet(), [m], { now: NOW, key: 'ladder' }), [], m.id);
});

test('a poor wallet starts its last ladder with what is left, an empty one stops', () => {
  const lost = i => ({ autoRun: true, strategy: 'ladder', status: 'lost', stake: 20, datePlaced: new Date(NOW - (20 - i) * HOUR).toISOString(), ladder: { no: i, step: 1, of: 6 }, selections: [{ matchId: 'old' + i }] });
  const nine = Array.from({ length: 9 }, (_, i) => lost(i + 1)), five = { ...lost(10), stake: 5 };
  assert.equal(ladder(wallet([...nine, five]), [match('a', [1.25, 6, 12])], { now: NOW, key: 'ladder' })[0].stake, 15);
  assert.deepEqual(ladder(wallet([...nine, lost(10)]), [match('a', [1.25, 6, 12])], { now: NOW, key: 'ladder' }), []);
});

test('The Comeback backs only the favourite, only in its leagues, for 2 RON at an estimated price', () => {
  const league = Object.keys(ASIA)[0], asia = { league };
  const [home] = comeback(wallet(), [match('a', [1.6, 4.2, 5.5], 5, asia)], { now: NOW });
  assert.equal(home.stake, COMEBACK.stake);
  assert.deepEqual([home.selections[0].market, home.selections[0].side, home.selections[0].bookmaker, home.selections[0].estimated], ['ht_ft', '2/1', 'Estimated', true]);
  assert.ok(home.totalOdds > 22 && home.totalOdds < 26.5, String(home.totalOdds));
  assert.match(explainTicket(home), /2\/1 \(Ha behind at half-time, then win\)/);
  assert.equal(comeback(wallet(), [match('b', [5.5, 4.2, 1.6], 5, asia)], { now: NOW })[0].selections[0].side, '1/2');
  assert.deepEqual(comeback(wallet(), [match('c', [2.6, 3.3, 2.7], 5, asia), match('d', [1.08, 11, 26], 5, asia), match('e', [1.6, 4.2, 5.5]), { ...match('f', [1.6, 4.2, 5.5], 5, asia), bookmakers: [] }], { now: NOW }), []);
  assert.deepEqual(comeback(wallet([home]), [match('a', [1.6, 4.2, 5.5], 5, asia)], { now: NOW }), [], 'one bet per match');
  assert.ok(comebackChance(0.75) > comebackChance(0.55));
});

test('the new AIs count as second division before the league starts, and follow it afterwards', () => {
  assert.deepEqual([...secondDivision({})].sort(), ['comeback', 'earlyGoal', 'ladder', 'ladderTwo', 'liveGoal']);
  assert.ok(!secondDivision({ league: { started: 'x', divisions: { ladder: 1, elo: 2 } } }).has('ladder'));
  assert.ok(secondDivision({ league: { started: 'x', divisions: { ladder: 1, elo: 2 } } }).has('elo'));
});
