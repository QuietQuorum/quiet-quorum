import test from 'node:test';
import assert from 'node:assert/strict';
import { doublePrice, overOneHalf, europeanGames, europeNext, feedGames, reborn, rebornForm, rebornMatchAllowed, rebornRest, rebornTable, scaledStake } from './reborn.js';
import { readOptions } from './strategies.js';
import { grade } from '../../src/services/practice.js';
import { parseStandings } from '../../src/services/standings.js';
import { buildModels } from './ratings.js';

const now = Date.parse('2026-11-30T12:00Z'), DAY = 86400000;
const m = (league, homeId, awayId) => ({ league, homeId, awayId });

test('league and team rules', () => {
  assert.ok(rebornMatchAllowed(m('700', '1', '2')));
  assert.ok(!rebornMatchAllowed(m('3914', '1', '2')), 'second division');
  assert.ok(!rebornMatchAllowed(m('770', '1', '2')), 'MLS');
  assert.ok(!rebornMatchAllowed(m('750', '1', '2')), 'Japan');
  for (const id of ['124', '2250', '436', '362', '134', '105', '2922', '148', '367']) {
    assert.ok(!rebornMatchAllowed(m('775', id, '9')) && !rebornMatchAllowed(m('775', '9', id)), id);
  }
  for (const id of ['110', '2572', '112', '104']) assert.ok(rebornMatchAllowed(m('730', id, '9')), id);
  assert.ok(!rebornMatchAllowed(m('730', '111', '114')), 'other Italian clubs');
  assert.ok(!rebornMatchAllowed(m('730', '110', '105')), 'Inter v Atalanta');
  assert.ok(!rebornMatchAllowed(m('775', '111', '9'), id => id === '111' ? '730' : '700'), 'Juventus in Europe');
  assert.ok(rebornMatchAllowed(m('775', '110', '9'), id => id === '110' ? '730' : '700'), 'Inter in Europe');
});

// Strong teams (S*) win everything, weak ones (W*) lose everything.
function world(n, { price = 1.40, days = 1 } = {}) {
  const results = [], matches = [];
  for (let i = 0; i < n; i++) {
    for (let k = 1; k <= 10; k++) {
      const home = k % 2 === 0, date = now - k * 4 * DAY;
      results.push({ date, league: '700', homeId: home ? 'S' + i : 'X' + i, awayId: home ? 'X' + i : 'S' + i,
        homeScore: home ? 2 : 0, awayScore: home ? 0 : 2 });
      results.push({ date, league: '700', homeId: home ? 'W' + i : 'Y' + i, awayId: home ? 'Y' + i : 'W' + i,
        homeScore: home ? 0 : 2, awayScore: home ? 2 : 0 });
    }
    matches.push({ id: 'g' + i, league: '700', homeId: 'S' + i, awayId: 'W' + i, home_team: 'S' + i, away_team: 'W' + i,
      sport_title: 'English Premier League', commence_time: new Date(now + days * DAY + i * 60000).toISOString(),
      bookmakers: [{ title: 'Book', markets: [{ key: 'h2h', outcomes: [
        { name: 'S' + i, price }, { name: 'Draw', price: 4.8 }, { name: 'W' + i, price: 8 }] }] }] });
  }
  return { models: buildModels(results, now), matches };
}
const run = (w, extra = {}, tickets = [], deposit = 20000) =>
  reborn({ deposit, tickets }, extra.matches || w.matches, { now, models: w.models, readOptions, later: extra.later });

test('main ticket: 2-4 favourites at combined odds 2.00-3.00, 60 RON', () => {
  const [t, ...rest] = run(world(5));
  assert.equal(rest.length, 0, 'five matches are not enough for a bomb as well');
  assert.equal(t.stake, 60);
  assert.ok(t.totalOdds >= 2 && t.totalOdds <= 3);
  assert.ok(t.selections.every(s => s.market === 'h2h' && s.side === 'home'));
});

test('bomb size: 6-8 legs, 10-12 when 10+ qualify, none under 6', () => {
  const openMain = { autoRun: true, status: 'pending', tier: 'main', stake: 60, selections: [] };
  const bomb = n => run(world(n), {}, [openMain])[0];
  assert.equal(bomb(5), undefined);
  assert.equal(bomb(6).selections.length, 6);
  assert.equal(bomb(9).selections.length, 8);
  assert.equal(bomb(10).selections.length, 10);
  assert.equal(bomb(20).selections.length, 12);
  assert.equal(bomb(6).stake, 10);
});

test('a match is never on both tickets, and one of each kind is open at a time', () => {
  const w = world(12), tickets = run(w);
  assert.deepEqual(tickets.map(t => t.tier), ['main', 'bomb']);
  const ids = tickets.flatMap(t => t.selections.map(s => s.matchId));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(run(w, {}, tickets).length, 0);
});

test('later fixtures reach only the bomb; other prices and poor form are out', () => {
  const w = world(8, { days: 5 });
  assert.deepEqual(run(w, { matches: [], later: w.matches }).map(t => t.tier), ['bomb']);
  assert.equal(run(world(8, { price: 1.10 })).length, 0);
  assert.equal(run(world(8, { price: 1.80 })).length, 0);
  const g = world(1);
  assert.ok(rebornForm(g.models.records, g.matches[0], 'home', now));
  assert.equal(rebornForm(g.models.records, g.matches[0], 'away', now), null);
  assert.equal(rebornForm(new Map(), g.matches[0], 'home', now), null);
  assert.equal(run(world(5), {}, [], 5900).length, 0, 'not enough money for the main ticket');
});

test('an abandoned game that will be finished later is never picked', () => {
  const w = world(8, { days: 5 });
  w.matches[0].resumed = true;
  const [bomb] = run(w, { matches: [], later: w.matches });
  assert.equal(bomb.selections.length, 7);
  assert.ok(bomb.selections.every(s => s.matchId !== 'g0'));
});

test('table: the backed team must be above its opponent once both have played 5 games', () => {
  const match = m('700', 'a', 'b');
  const table = (rankA, rankB, played = 12) => ({ 700: { name: 'PL', rows: [{ id: 'a', rank: rankA, played }, { id: 'b', rank: rankB, played }] } });
  assert.equal(rebornTable(table(2, 1), match, 'home'), null);
  assert.ok(rebornTable(table(1, 2), match, 'home').gap > 0);
  assert.equal(rebornTable(table(1, 2), match, 'away'), null);
  assert.deepEqual(rebornTable(table(2, 1, 4), match, 'home'), { gap: 0 });
  assert.deepEqual(rebornTable({}, match, 'home'), { gap: 0 });
});

test('a European game soon after keeps a team off the main ticket, not off the bomb', () => {
  const w = world(6);
  const euro = { id: 'e', league: '775', homeId: 'S0', awayId: 'Z', home_team: 'S0', away_team: 'Z',
    commence_time: new Date(now + 4 * DAY).toISOString(), bookmakers: [] };
  const games = europeanGames([euro]);
  assert.ok(europeNext(games, w.matches[0], 'home'));
  assert.ok(!europeNext(games, w.matches[0], 'away'));
  assert.ok(!europeNext(games, euro, 'home'), 'the European match itself is fine');
  assert.ok(!europeNext(europeanGames([{ ...euro, awayId: 'W0' }]), w.matches[0], 'home'), 'both teams play in Europe');
  assert.ok(!europeNext(europeanGames([{ ...euro, commence_time: new Date(now + 9 * DAY).toISOString() }]), w.matches[0], 'home'));
  const main = run(w, { later: [euro] }).find(t => t.tier === 'main');
  assert.ok(!main.selections.some(s => s.matchId === 'g0'));
  const openMain = { autoRun: true, status: 'pending', tier: 'main', stake: 60, selections: [] };
  assert.ok(run(w, { later: [euro] }, [openMain])[0].selections.some(s => s.matchId === 'g0'));
});

test('standings parsing: one group, sorted by rank; anything else gives no table', () => {
  const entry = (id, rank) => ({ team: { id, displayName: 'T' + id }, note: { description: 'Champions League' },
    stats: Object.entries({ rank, gamesPlayed: 5, wins: 3, ties: 1, losses: 1, pointsFor: 9, pointsAgainst: 4, points: 10 }).map(([name, value]) => ({ name, value })) });
  const group = { standings: { entries: [entry('2', 2), entry('1', 1)] } };
  const rows = parseStandings({ children: [group] });
  assert.deepEqual(rows.map(r => r.id), ['1', '2']);
  assert.equal(rows[0].points, 10);
  assert.equal(parseStandings({ children: [group, group] }), null);
  assert.equal(parseStandings({}), null);
});

test('rest: a tired team with a fresher opponent stays off the main ticket, not off the bomb', () => {
  const w = world(6);
  const game = w.matches[0], start = Date.parse(game.commence_time);
  const midweek = (id, days) => ({ id: 'mid' + id, league: '3952', homeId: id, awayId: 'Q', commence_time: new Date(start - days * DAY).toISOString(), bookmakers: [] });
  const rest = extra => rebornRest(w.models.records, feedGames(extra), game, 'home');
  assert.deepEqual(rest([]), { me: 5, them: 5, tired: false });
  assert.deepEqual(rest([midweek('S0', 3)]), { me: 3, them: 5, tired: true });
  assert.equal(rest([midweek('S0', 4)]).tired, false);
  assert.equal(rest([midweek('S0', 3), midweek('W0', 3)]).tired, false, 'both played');
  assert.equal(rest([{ ...midweek('S0', 2), league: '19834' }]).tired, false, 'friendlies do not count');
  const extra = [...w.matches, midweek('S0', 2)];
  assert.ok(!run(w, { matches: extra }).find(t => t.tier === 'main').selections.some(s => s.matchId === 'g0'));
  const openMain = { autoRun: true, status: 'pending', tier: 'main', stake: 60, selections: [] };
  assert.ok(run(w, { matches: extra }, [openMain])[0].selections.some(s => s.matchId === 'g0'));
});

test('scaled: same picks, 5% and 1% of the bankroll, counting money on open tickets', () => {
  const w = world(12);
  const scaled = (deposit, tickets = []) => reborn({ deposit, tickets }, w.matches, { now, models: w.models, readOptions, key: 'rebornScaled', stakeFor: scaledStake });
  const fixed = run(w), a = scaled(20000);
  assert.deepEqual(a.map(t => t.selections.map(s => s.matchId)), fixed.map(t => t.selections.map(s => s.matchId)));
  assert.deepEqual(a.map(t => [t.strategy, t.tier, t.stake]), [['rebornScaled', 'main', 10], ['rebornScaled', 'bomb', 2]]);
  assert.equal(scaled(50000)[0].stake, 25);
  assert.deepEqual(scaled(5000).map(t => t.stake), [2.5, 1], 'a small wallet still bets, at least 1 RON');
  assert.equal(scaled(50).length, 0);
  // 200 RON with a 10 RON main ticket open: the bomb is still 1% of 200.
  assert.deepEqual(scaled(20000, [{ ...a[0] }]).map(t => [t.tier, t.stake]), [['bomb', 2]]);
});

test('plus: worked-out prices', () => {
  assert.equal(doublePrice(3.4, 2.1), 1.29);
  // The estimate is close to a Poisson total with the same mean, whatever the line.
  const below = (mean, max) => Array.from({ length: max + 1 }, (_, k) => k).reduce((s, k) => s + Math.exp(-mean) * mean ** k / [1, 1, 2, 6][k], 0);
  for (const line of [2.5, 3.5]) assert.ok(Math.abs(overOneHalf(line, 1 - below(3, Math.floor(line))) - (1 - below(3, 1))) < 0.001);
});

// World of away favourites (X2) or open games (over 1.5): change the prices and form of the basic world.
const plus = (w, matches, tickets = []) => reborn({ deposit: 20000, tickets }, matches, { now, models: w.models, readOptions, key: 'rebornPlus', plus: true });
const away = (m, price = 2.1) => ({ ...m, home_team: m.away_team, away_team: m.home_team, homeId: m.awayId, awayId: m.homeId,
  bookmakers: [{ title: 'Book', markets: [{ key: 'h2h', outcomes: [{ name: m.away_team, price: 3.5 }, { name: 'Draw', price: 3.4 }, { name: m.home_team, price }] }] }] });

test('plus: X2 for a better team away, only there, at most one on the main ticket and three on the bomb', () => {
  const w = world(16);
  const mixed = w.matches.map((m, i) => i < 8 ? away(m) : m);
  assert.equal(run(w, { matches: w.matches.map(m => away(m)) }).length, 0, 'plain REBORN ignores them');
  const [main, bomb] = plus(w, mixed);
  const doubles = t => t.selections.filter(s => s.market === 'double');
  assert.ok(doubles(main).length <= 1);
  assert.ok(doubles(bomb).length <= 3 && doubles(bomb).length >= 1);
  const leg = doubles(bomb)[0];
  assert.equal(leg.side, 'drawAway');
  assert.equal(leg.price, 1.29);
  assert.match(leg.selection, / or draw$/);
  assert.match(leg.rationale, /away · /);
  const settle = (h, a) => grade({ selections: [leg] }, { [leg.matchId]: { homeScore: h, awayScore: a } });
  assert.deepEqual([settle(1, 1), settle(0, 2), settle(1, 0)], ['won', 'won', 'lost']);
  assert.equal(plus(w, w.matches.map(m => away(m, 2.8))).length, 0, 'above 2.60');
  // A favourite at home at 2.10 is not covered with a draw.
  const home = w.matches.map(m => ({ ...m, bookmakers: [{ title: 'Book', markets: [{ key: 'h2h', outcomes: [{ name: m.home_team, price: 2.1 }, { name: 'Draw', price: 3.4 }, { name: m.away_team, price: 3.5 }] }] }] }));
  assert.equal(plus(w, home).length, 0);
});

test('plus: in open games the pick becomes a Bet Builder with over 1.5 goals, within the limits', () => {
  // Strong teams win 3-1 and weak ones lose 1-3: 4 goals a game, so every game is open.
  const results = [];
  for (let i = 0; i < 16; i++) for (let k = 1; k <= 10; k++) {
    const home = k % 2 === 0, date = now - k * 4 * DAY;
    results.push({ date, league: '700', homeId: home ? 'S' + i : 'X' + i, awayId: home ? 'X' + i : 'S' + i, homeScore: home ? 3 : 1, awayScore: home ? 1 : 3 },
      { date, league: '700', homeId: home ? 'W' + i : 'Y' + i, awayId: home ? 'Y' + i : 'W' + i, homeScore: home ? 1 : 3, awayScore: home ? 3 : 1 });
  }
  const w = { models: buildModels(results, now) };
  const goals = m => ({ ...m, bookmakers: [{ title: 'Book', markets: [m.bookmakers[0].markets[0],
    { key: 'total', title: 'Total goals', outcomes: [{ name: 'over 2.5', side: 'over', line: 2.5, price: 1.6 }, { name: 'under 2.5', side: 'under', line: 2.5, price: 2.3 }] }] }] });
  const matches = world(16).matches.map(goals);
  const [main, bomb] = plus(w, matches);
  const builders = t => [...new Set(t.selections.filter(s => s.builderId).map(s => s.builderId))];
  assert.ok(builders(main).length <= 1);
  assert.ok(builders(bomb).length >= 1 && builders(bomb).length <= 3);
  for (const t of [main, bomb]) {
    // Each builder is the pick plus over 1.5 on the same match, and the legs multiply to the ticket odds.
    for (const id of builders(t)) {
      const [pick, over] = t.selections.filter(s => s.builderId === id);
      assert.equal(pick.matchId, over.matchId);
      assert.deepEqual([pick.market, over.market, over.line, over.side], ['h2h', 'total', 1.5, 'over']);
      assert.ok(Math.abs(pick.price * over.price - pick.builderPrice) < 0.01 && pick.builderPrice > pick.price);
      assert.ok(over.probability > 0.5 && over.probability < 1);
      assert.match(over.rationale, /Bet Builder with/);
      const settle = (h, a) => grade({ selections: [pick, over] }, { [pick.matchId]: { homeScore: h, awayScore: a, homeTeam: pick.teams[0], awayTeam: pick.teams[1], winningSelection: h > a ? pick.teams[0] : h < a ? pick.teams[1] : 'Draw' } });
      assert.deepEqual([settle(2, 0), settle(1, 0), settle(1, 1)], ['won', 'lost', 'lost']);
    }
    const product = t.selections.reduce((p, s) => p * s.price, 1);
    assert.ok(Math.abs(product - t.totalOdds) / t.totalOdds < 0.01);
  }
  // No goals line, or closed games (2-0 wins, 2 goals a game): no builders.
  assert.equal(plus(w, world(16).matches).flatMap(t => t.selections).filter(s => s.builderId).length, 0);
  const closed = world(16);
  assert.equal(plus(closed, closed.matches.map(goals)).flatMap(t => t.selections).filter(s => s.builderId).length, 0);
});

test('plus: without extra picks it plays exactly like REBORN', () => {
  const w = world(12);
  const ids = list => list.map(t => [t.tier, t.stake, t.selections.map(s => s.matchId)]);
  assert.deepEqual(ids(plus(w, w.matches)), ids(run(w)));
});
