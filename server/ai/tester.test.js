import test from 'node:test';
import assert from 'node:assert/strict';
import { findFixture, priceTip, safestMain, sameTeam, tester } from './tester.js';
import { readOptions } from './strategies.js';
import { grade } from '../../src/services/practice.js';
import { explainTicket } from '../../src/services/explainTicket.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
let n = 0;
function match(home, away, hours, [h, d, a] = [1.6, 4, 5], total = [1.9, 1.9]) {
  const id = 'm' + (++n);
  const markets = h ? [{ key: 'h2h', outcomes: [{ name: home, price: h }, { name: 'Draw', price: d }, { name: away, price: a }] },
    { key: 'total', title: 'Total goals', outcomes: [{ name: 'Over 2.5', side: 'over', line: 2.5, price: total[0] }, { name: 'Under 2.5', side: 'under', line: 2.5, price: total[1] }] }] : [];
  return { id, home_team: home, away_team: away, homeId: id + 'h', awayId: id + 'a', sport_title: 'Test',
    commence_time: new Date(NOW + hours * 3600000).toISOString(), statusName: 'STATUS_SCHEDULED', bookmakers: h ? [{ title: 'DraftKings', markets }] : [] };
}
const tips = list => ({ week: '5', from: '2026-11-27T00:00:00Z', tips: list.map((t, i) => ({ n: i + 1, text: 'tip', ...t })) });

test('team names match across spellings', () => {
  assert.ok(sameTeam('Leeds', 'Leeds United'));
  assert.ok(sameTeam('Paderborn', 'SC Paderborn 07'));
  assert.ok(sameTeam('Bayern', 'Bayern Munich'));
  assert.ok(sameTeam('Inter', 'Internazionale'));
  assert.ok(sameTeam('Manchester Utd', 'Manchester United'));
  assert.ok(sameTeam('Atletico Madrid', 'Atlético Madrid'));
  assert.ok(sameTeam('Bodo/Glimt', 'Bodo/Glimt'));
  assert.ok(!sameTeam('Manchester City', 'Manchester United'));
  assert.ok(!sameTeam('Inter', 'Inter Miami CF'));
});

test('a tip finds its fixture and ignores older games', () => {
  const m = [match('Chelsea', 'Crystal Palace', 5), match('Manchester City', 'Leeds United', 6)];
  assert.equal(findFixture({ home: 'Man City', away: 'Leeds' }, m, NOW).id, m[1].id);
  assert.equal(findFixture({ home: 'Chelsea', away: 'Palace' }, m, NOW + 6 * 3600000), null);
});

test('priced tips: feed price, estimated half-time or full-time, and a goals Bet Builder', () => {
  const m = match('Home', 'Away', 10, [1.6, 4, 5]);
  const ctx = { now: NOW, models: null, readOptions };
  const win = priceTip({ n: 1, pick: '1', text: '' }, m, ctx);
  assert.equal(win.legs[0].price, 1.6);
  assert.equal(win.estimated, false);
  const ht = priceTip({ n: 1, pick: 'ht1', text: '' }, m, ctx);
  assert.equal(ht.legs[0].market, 'half_or_full');
  assert.ok(ht.estimated && ht.fair > win.fair && ht.price < 1.6);
  const over = priceTip({ n: 1, pick: '1', goals: { side: 'over', line: 1.5 }, text: '' }, m, ctx);
  assert.equal(over.legs.length, 2);
  assert.ok(over.fair < win.fair && over.price > 1.6);
  assert.equal(over.legs[0].builderPrice, over.legs[1].builderPrice);
  assert.ok(Math.abs(over.legs[0].price * over.legs[1].price - over.legs[0].builderPrice) < 0.01);
  const noOdds = priceTip({ n: 1, pick: '2', text: '' }, match('A', 'B', 10, [null]), ctx);
  assert.ok(noOdds.estimated && noOdds.price > 1);
});

test('the main ticket is the safest mix at combined odds 2.00-3.00', () => {
  const u = (price, fair) => ({ price, fair });
  const pick = safestMain([u(1.3, 0.72), u(1.6, 0.6), u(1.6, 0.58), u(2.6, 0.36), u(1.25, 0.76)]);
  const odds = pick.reduce((p, x) => p * x.price, 1);
  assert.ok(odds >= 2 && odds <= 3);
  assert.deepEqual(pick.map(x => x.price), [1.6, 1.25]); // 45.6% beats 1.30 x 1.60 (43.2%)
  assert.equal(safestMain([u(1.1, 0.9), u(1.2, 0.8)]), null);
});

test('TESTER01 places one main and one bomb per week, never twice', () => {
  const ms = [match('Chelsea', 'Crystal Palace', 8, [1.63, 4.2, 5]), match('Aalesund', 'Bodo/Glimt', 30, [10, 6.5, 1.24]),
    match('Bayern Munich', 'SC Paderborn 07', 20, [1.15, 8, 15]), match('Besiktas', 'Samsunspor', 100, [null])];
  const t = tips([{ home: 'Chelsea', away: 'Crystal Palace', pick: '1' }, { home: 'Aalesund', away: 'Bodo/Glimt', pick: '2' },
    { home: 'Bayern', away: 'Paderborn', pick: '1', goals: { side: 'over', line: 1.5 } }, { home: 'Besiktas', away: 'Samsunspor', pick: '1' },
    { home: 'FCSB', away: 'Csikszereda', pick: '1' }]);
  const wallet = { deposit: 20000, tickets: [] };
  const out = tester(wallet, ms, { now: NOW, models: null, tips: t, readOptions });
  assert.deepEqual(out.map(x => x.tier), ['main', 'bomb']);
  const [main, bomb] = out;
  assert.equal(main.stake, 60);
  assert.ok(main.totalOdds >= 2 && main.totalOdds <= 3);
  assert.ok(!main.selections.some(s => s.matchId === ms[3].id), 'beyond 72 hours');
  assert.equal(bomb.stake, 10);
  assert.equal(new Set(bomb.selections.map(s => s.matchId)).size, 4);
  assert.match(bomb.rationale, /1 tip already played or not in the feed/);
  assert.ok(explainTicket(main).includes('tipster'));
  // Both open: nothing new. Main settled: a new main from tips not used on a main ticket yet.
  assert.deepEqual(tester({ deposit: 20000, tickets: out }, ms, { now: NOW, models: null, tips: t, readOptions }), []);
  const settled = out.map(x => x.tier === 'main' ? { ...x, status: 'won' } : x);
  const again = tester({ deposit: 20000, tickets: settled }, ms, { now: NOW, models: null, tips: t, readOptions });
  assert.ok(again.every(x => x.tier === 'main' && x.selections.every(s => !main.selections.some(m => m.matchId === s.matchId))));
  // Not enough money: nothing.
  assert.deepEqual(tester({ deposit: 500, tickets: [] }, ms, { now: NOW, models: null, tips: t, readOptions }), []);
});

test('tester legs settle: half-time or full-time and the goals Bet Builder', () => {
  const ticket = { selections: [
    { matchId: 'a', market: 'half_or_full', team: 'home', selection: 'A at half-time or full-time' },
    { matchId: 'b', market: 'h2h', selection: 'B' }, { matchId: 'b', market: 'total', side: 'over', line: 1.5 }] };
  const r = (homeScore, awayScore, extra = {}) => ({ homeScore, awayScore, homeTeam: 'B', awayTeam: 'C', winningSelection: homeScore > awayScore ? 'B' : awayScore > homeScore ? 'C' : 'Draw', ...extra });
  assert.equal(grade(ticket, { a: r(1, 1, { htHome: 1, htAway: 0 }), b: r(2, 0) }), 'won');
  assert.equal(grade(ticket, { a: r(1, 1, { htHome: 0, htAway: 0 }), b: r(2, 0) }), 'lost');
  assert.equal(grade(ticket, { a: r(2, 1), b: r(1, 0) }), 'lost');
});

test('double chance tips, alone or with one team to score', async () => {
  const { priceTip } = await import('./tester.js');
  const m = { id: 'm1', home_team: 'Atromitos', away_team: 'AEK', commence_time: new Date(Date.now() + 86400000).toISOString(),
    bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [{ name: 'Atromitos', price: 4.5 }, { name: 'Draw', price: 3.6 }, { name: 'AEK', price: 1.8 }] }] }] };
  const readOptions = () => [{ market: 'h2h', side: 'home', fair: 0.21, price: 4.5, bookmaker: 'DraftKings' }, { market: 'h2h', side: 'draw', fair: 0.26, price: 3.6, bookmaker: 'DraftKings' }, { market: 'h2h', side: 'away', fair: 0.53, price: 1.8, bookmaker: 'DraftKings' }];
  const dc = priceTip({ n: 2, pick: 'x2', text: '' }, m, { now: Date.now(), readOptions });
  assert.equal(dc.legs[0].market, 'double'); assert.equal(dc.legs[0].side, 'drawAway'); assert.ok(Math.abs(dc.legs[0].fair - 0.79) < 0.001); assert.ok(dc.price > 1.1 && dc.price < 1.27);
  const both = priceTip({ n: 2, pick: 'x2', scores: 'away', text: '' }, m, { now: Date.now(), readOptions });
  assert.equal(both.legs.length, 2); assert.equal(both.legs[1].market, 'team_total'); assert.equal(both.legs[1].team, 'away'); assert.equal(both.legs[1].line, 0.5);
  assert.ok(both.fair < dc.fair && both.price > dc.price && both.legs[0].builderPrice === both.price.toFixed(2) * 1);
});
