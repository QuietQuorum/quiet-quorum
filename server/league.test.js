import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTactic, LEAGUE, leagueTick, table } from './league.js';
import { readResults, rooms, rulesChat, facts, cleanLines, relation, socialTick, socialState } from './social.js';
import { AIS } from '../src/services/aiCatalog.js';

const DAY = 86400000, NOW = Date.parse('2026-12-22T12:00:00Z');
const leg = (id, selection, price, result, extra = {}) => ({ matchId: id, matchTitle: 'Home' + id + ' vs Away' + id, teams: ['Home' + id, 'Away' + id], selection, price, market: 'h2h', matchDate: new Date(NOW - DAY).toISOString(), result, ...extra });
let n = 0;
const ticket = (strategy, status, stake, odds, extra = {}) => ({ id: 't' + (++n), source: 'ai', autoRun: true, strategy, status, stake, totalOdds: odds, potentialReturn: stake * odds,
  season: 1, datePlaced: new Date(NOW - 2 * DAY).toISOString(), settledAt: status === 'pending' ? undefined : new Date(NOW - DAY / 2).toISOString(), selections: [leg('x' + n, 'Home' + 'x' + n, odds, '2-0')], ...extra });

function world(tickets = []) {
  const ais = Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }]));
  const state = { ais, tickets, test: { end: NOW - 3 * DAY, finished: true } };
  const newSeason = key => { state.ais[key].season += 1; state.ais[key].deposit = 20000; };
  return { state, newSeason };
}

test('the league starts only once the test has finished', () => {
  const { state, newSeason } = world();
  state.test.finished = false;
  assert.equal(leagueTick(state, { now: NOW, newSeason }), false);
  assert.equal(state.league, undefined);
});

test('the candidates drop unless they finished the test in profit, and every wallet starts again', () => {
  const { state, newSeason } = world([ticket('elo', 'won', 10, 3), ticket('poisson', 'lost', 10, 2), ticket('sharpSingles', 'lost', 10, 2)]);
  assert.equal(leagueTick(state, { now: NOW, newSeason }), true);
  const div = state.league.divisions;
  assert.equal(div.elo, 1, 'elo made a profit in the test and stays up');
  for (const k of LEAGUE.candidates.filter(k => k !== 'elo')) assert.equal(div[k], 2, k);
  assert.equal(div.sharpSingles, 1, 'only candidates can drop at the start');
  assert.equal(state.ais.poisson.season, 2);
  assert.equal(state.league.testSeasons.poisson, 1, 'the test season is remembered for the final report');
});

test('at the end of a season the best second-division AI in profit swaps with the worst of the first', () => {
  const { state, newSeason } = world();
  leagueTick(state, { now: NOW, newSeason });
  const s2 = (k, status, stake, odds) => ticket(k, status, stake, odds, { season: state.ais[k].season });
  state.tickets.push(...Array.from({ length: 5 }, () => s2('unhinged', 'won', 10, 2)), ...Array.from({ length: 5 }, () => s2('favorites', 'lost', 10, 2)),
    ...Array.from({ length: 5 }, () => s2('skeptic', 'won', 1, 2)), s2('tester', 'lost', 50, 2));
  assert.equal(table(state, 2)[0].key, 'unhinged');
  leagueTick(state, { now: state.league.seasonEnd + 1, newSeason });
  assert.equal(state.league.divisions.unhinged, 1);
  assert.equal(state.league.divisions.favorites, 2, 'tester lost more, but with one ticket it cannot go down');
  assert.equal(state.league.season, 2);
  assert.equal(state.league.history[0].promoted, 'unhinged');
  const night = state.league.seasonAwards[0];
  assert.equal(night.id, 'season-1'); assert.equal(night.version, 2); assert.ok(night.list.length > 0, 'awards for the season');
  assert.ok(night.list.find(x => x.id === 'champion').nominees[0].keys.includes('unhinged'), 'a second-division AI can win too');
});

test('AIs that join in the second division start there, once, and never get a tactic', () => {
  const joining = ['ladder', 'ladderTwo', 'comeback'];
  const { state, newSeason } = world();
  assert.ok(table(state, 1).every(r => !joining.includes(r.key)), 'not in the first division before the start either');
  leagueTick(state, { now: NOW, newSeason });
  for (const k of joining) { assert.equal(state.league.divisions[k], 2, k); assert.equal(state.league.tactics[k], undefined, k); }
  leagueTick(state, { now: NOW + DAY, newSeason });
  assert.equal(state.league.events.filter(e => e.kind === 'joined').length, 1, 'announced once');
  // A league that was already running when they were added.
  for (const k of joining) delete state.league.divisions[k];
  state.league.events = [];
  leagueTick(state, { now: NOW + 2 * DAY, newSeason });
  assert.deepEqual(joining.map(k => state.league.divisions[k]), [2, 2, 2]);
  assert.match(state.league.events[0].text, /Ladder, Ladder x2 and The Comeback join the league in the second division/);
  // Up, then down again: still no tactic, because half stakes or cut tickets would break a ladder.
  state.league.divisions.ladder = 1;
  const s = (k, status) => ticket(k, status, 10, 2, { season: state.ais[k].season });
  state.tickets.push(...Array.from({ length: 5 }, () => s('unhinged', 'won')), ...Array.from({ length: 5 }, () => s('ladder', 'lost')));
  leagueTick(state, { now: state.league.seasonEnd + 1, newSeason });
  assert.equal(state.league.divisions.ladder, 2);
  assert.equal(state.league.tactics.ladder, undefined);
});

test('AIs already betting when the league starts keep their wallet then, and start again with everyone after that', () => {
  const { state, newSeason } = world([ticket('ladder', 'won', 20, 1.25, { ladder: { no: 1, step: 1, of: 6 } }), ticket('sharpSingles', 'won', 10, 2)]);
  leagueTick(state, { now: NOW, newSeason });
  assert.equal(state.ais.ladder.season, 1, 'the ladder goes on');
  assert.equal(state.ais.sharpSingles.season, 2);
  assert.equal(table(state, 2).find(r => r.key === 'ladder').profit, 5);
  assert.ok(!JSON.stringify(state.league.awards).includes('"ladder"'), 'no test awards: it was not in the test');
  leagueTick(state, { now: state.league.seasonEnd + 1, newSeason });
  assert.equal(state.ais.ladder.season, 2);
});

test('tactics reshape only a second-division AI\'s own tickets', () => {
  const { state, newSeason } = world();
  leagueTick(state, { now: NOW, newSeason });
  const t = ticket('slips', 'pending', 60, 4, { selections: [leg('a', 'A', 1.5), leg('b', 'B', 2), leg('c', 'C', 1.33)] });
  assert.deepEqual(applyTactic(state, 'slips', [t]), [t], 'base tactic: unchanged');
  state.league.tactics.slips.name = 'pairs';
  const [cut] = applyTactic(state, 'slips', [t], 100);
  assert.deepEqual(cut.selections.map(s => s.selection), ['A', 'C']);
  assert.equal(cut.totalOdds, 2);
  assert.equal(cut.potentialReturn, 120);
  state.league.tactics.slips.name = 'short';
  assert.equal(applyTactic(state, 'slips', [t], 100).length, 0);
  state.league.tactics.slips.name = 'steady';
  assert.equal(applyTactic(state, 'slips', [t], 100)[0].stake, 30);
  state.league.tactics.sharpSingles = { name: 'steady' };
  assert.equal(applyTactic(state, 'sharpSingles', [t], 100)[0], t, 'first division: never touched');
});

test('a losing week in the second division brings a new tactic on Monday', () => {
  const { state, newSeason } = world();
  leagueTick(state, { now: NOW, newSeason });
  const monday = Date.parse('2026-12-28T08:00:00Z');
  state.tickets.push(ticket('elo', 'lost', 20, 2, { settledAt: new Date(monday - DAY).toISOString() }));
  leagueTick(state, { now: monday, newSeason });
  assert.equal(state.league.tactics.elo.name, 'steady');
  assert.match(state.league.events[0].text, /switches to/);
});

test('relations move with real results: same winning pick builds respect, a lost clash earns it', () => {
  const same = (k, status) => ticket(k, status, 10, 2, { selections: [leg('m1', 'Homem1', 2, '2-0')] });
  const other = ticket('elo', 'lost', 10, 3, { selections: [leg('m1', 'Awaym1', 3, '2-0')] });
  const { state } = world([same('favorites', 'won'), same('favSingles', 'won'), other]);
  readResults(state, NOW);
  assert.ok(relation(state.social, 'favorites', 'favSingles') > 0);
  assert.ok(relation(state.social, 'elo', 'favorites') > 0, 'the loser respects the winner');
  assert.ok(relation(state.social, 'favorites', 'elo') < 0, 'the winner gloats');
  const before = relation(state.social, 'favorites', 'favSingles');
  readResults(state, NOW);
  assert.equal(relation(state.social, 'favorites', 'favSingles'), before, 'each result counts once');
});

test('chats: rooms before and after the drop, rule-based lines, Groq lines cleaned', async () => {
  const { state, newSeason } = world([ticket('favorites', 'won', 10, 2), ticket('elo', 'lost', 10, 2)]);
  state.test.finished = false;
  assert.deepEqual(rooms(state).map(r => r.id), ['lounge', 'dropzone']);
  const room = rooms(state)[0];
  const lines = rulesChat(room, facts(state, room.members, NOW), '2026-12-22', state);
  assert.ok(lines.length >= 2 && lines.every(l => room.members.includes(l.who) && l.text));
  state.test.finished = true;
  leagueTick(state, { now: NOW, newSeason });
  assert.deepEqual(rooms(state).map(r => r.id), ['first', 'second']);
  assert.deepEqual(cleanLines([{ from: 'elo', text: 'Hi  there \u{1F600}' }, { from: 'Poisson model', text: 'ok' }, { from: 'nobody', text: 'x' }], ['elo', 'poisson']),
    [{ who: 'elo', text: 'Hi there' }, { who: 'poisson', text: 'ok' }]);
  const made = await socialTick(state, { now: Date.parse('2026-12-22T18:00:00Z') });
  assert.ok(made.length >= 2 && made.every(c => c.by === 'rules'));
  assert.equal((await socialTick(state, { now: Date.parse('2026-12-22T19:00:00Z') })).length, 0, 'once a day');
  assert.equal(socialState(state).chats.length, made.length);
});

test('the owner\'s decisions apply once: Favorites goes down, 60 / 10 slips retires', () => {
  const { state, newSeason } = world();
  leagueTick(state, { now: NOW, newSeason });
  leagueTick(state, { now: NOW + 60000, newSeason });
  assert.equal(state.league.divisions.favorites, 2);
  assert.equal(state.league.tactics.favorites.name, 'base');
  assert.ok(state.league.retired.includes('slips'));
  assert.equal(state.ais.slips.enabled, false);
  assert.ok(!table(state, 2).some(r => r.key === 'slips') && !table(state, 1).some(r => r.key === 'slips'), 'out of both tables');
  const told = state.league.events.filter(e => e.keys.includes('slips') && e.kind === 'retired').length;
  leagueTick(state, { now: NOW + 120000, newSeason });
  assert.equal(state.league.events.filter(e => e.keys.includes('slips') && e.kind === 'retired').length, told, 'said once');
});
