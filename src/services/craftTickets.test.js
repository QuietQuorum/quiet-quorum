import test from 'node:test';
import assert from 'node:assert/strict';
import { craftTickets, STYLES } from './craftTickets.js';

const now = Date.parse('2026-11-30T10:00Z');
const prices = [[1.3, 5.5, 10], [1.4, 4.8, 8], [1.5, 4.4, 6.5], [1.6, 4.1, 5.6], [2.1, 3.4, 3.6], [1.25, 6, 12], [1.7, 3.9, 5], [1.45, 4.6, 7]];
const game = (i, hours = 20, league = '700') => ({ id: 'm' + i, league, home_team: 'H' + i, away_team: 'A' + i, commence_time: new Date(now + hours * 3600000 + i * 60000).toISOString(),
  bookmakers: [{ title: 'Book', markets: [
    { key: 'h2h', outcomes: ['H' + i, 'Draw', 'A' + i].map((name, k) => ({ name, price: prices[i % 8][k] })) },
    { key: 'total', title: 'Total goals', outcomes: [{ name: 'over 2.5', side: 'over', line: 2.5, price: 1.7 + i % 4 / 20 }, { name: 'under 2.5', side: 'under', line: 2.5, price: 2.1 - i % 4 / 20 }] }] }] });
const games = Array.from({ length: 24 }, (_, i) => game(i));

test('every style gives different tickets inside its own limits, one pick per match', () => {
  for (const [key, style] of Object.entries(STYLES)) {
    const { tickets } = craftTickets(games, { style: key }, now);
    if (key === 'value') { assert.equal(tickets.length, 0, 'one bookmaker has nothing to compare with'); continue; }
    assert.ok(tickets.length >= 2, key + ' offers a choice');
    assert.equal(new Set(tickets.map(t => t.legs.map(l => l.match.id + l.selection).sort().join())).size, tickets.length, key);
    for (const t of tickets) {
      assert.ok(t.legs.length >= style.legs[0] && t.legs.length <= style.legs[1], key);
      assert.ok(t.odds >= style.odds[0] && t.odds <= style.odds[1], key + ' ' + t.odds);
      assert.equal(new Set(t.legs.map(l => l.match.id)).size, t.legs.length);
      assert.ok(t.legs.every(l => style.markets.includes(l.market) && l.price >= style.price[0] && l.price <= style.price[1]));
      assert.ok(t.expected < 0, 'the margin is always there with one bookmaker');
    }
    const likely = tickets.find(t => t.name === 'Most likely');
    assert.ok(tickets.every(t => t.chance <= likely.chance + 1e-9), key);
  }
});

test('time, league and size options', () => {
  const mixed = [...games.slice(0, 12), ...Array.from({ length: 8 }, (_, i) => game(100 + i, 70)), ...Array.from({ length: 8 }, (_, i) => game(200 + i, 4, '770'))];
  const ids = o => craftTickets(mixed, { style: 'main', ...o }, now).tickets.flatMap(t => t.legs.map(l => Number(l.match.id.slice(1))));
  assert.ok(ids({ when: '48h' }).every(i => i < 100 || i >= 200));
  assert.ok(ids({ when: 'today' }).every(i => i >= 200));
  assert.ok(ids({ leagues: 'europe' }).every(i => i < 200));
  for (const size of [1, 3, 6]) assert.ok(craftTickets(games, { style: 'main', size }, now).tickets.every(t => t.legs.length === size));
  assert.deepEqual(craftTickets([], {}, now), { tickets: [], matches: 0 });
});

test('better price compares a bookmaker with the others and ignores exchanges', () => {
  const g = game(4);
  const book = (title, p) => ({ title, extra: true, markets: [{ key: 'h2h', outcomes: ['H4', 'Draw', 'A4'].map((name, k) => ({ name, price: p[k] })) }] });
  const run = title => craftTickets([{ ...g, bookmakers: [book('One', [2.1, 3.4, 3.6]), book('Two', [2.1, 3.4, 3.6]), book(title, [2.27, 3.3, 3.3])] }], { style: 'value' }, now).tickets;
  const [t] = run('Three');
  assert.deepEqual([t.legs[0].selection, t.legs[0].bookmaker], ['H4', 'Three']);
  assert.ok(t.expected > 0.01);
  assert.equal(run('Betfair').length, 0);
});
