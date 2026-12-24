import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeSeason, simulate } from './simulate.js';
import { explainTicket } from './explainTicket.js';
import { AI } from '../../server/ai/strategies.js';

const load = s => JSON.parse(fs.readFileSync(new URL('../../public/sim/' + s + '.json', import.meta.url), 'utf8'));
const run = options => { const it = simulate(options); let step; do step = it.next(); while (!step.done); return step.value; };

const warmup = load('2223');
const season = load('2324');
// The first three months are enough to check the rules.
const cut = Date.UTC(2023, 10, 1) / 60000;
const short = { ...season, rows: season.rows.filter(r => r[1] < cut) };
const games = file => [...decodeSeason(warmup), ...decodeSeason(file)];
const KEYS = ['favorites', 'price', 'slips', 'elo', 'poisson', 'sharpSingles', 'reborn', 'skeptic', 'unhinged'];
const strip = tickets => tickets.map(({ id, status, settledAt, selections, ...t }) => ({ ...t, selections: selections.map(({ result, ...s }) => s) }));

test('no peeking: changing every result after a day does not change any ticket placed up to that day', () => {
  const turn = Date.UTC(2023, 9, 1, 9);
  const changed = { ...short, rows: short.rows.map(r => r[1] * 60000 + 3 * 3600000 > turn ? [...r.slice(0, 4), r[5] + 1, r[4], ...r.slice(6)] : r) };
  const a = run({ games: games(short), seasons: ['2324'], keys: KEYS, start: 2000 });
  const b = run({ games: games(changed), seasons: ['2324'], keys: KEYS, start: 2000 });
  const before = report => Object.fromEntries(report.map(r => [r.key, strip(r.tickets.filter(t => Date.parse(t.datePlaced) <= turn))]));
  const x = before(a), y = before(b);
  assert.deepEqual(x, y);
  assert.ok(x.reborn.length && x.slips.length && x.poisson.length, 'there was something to compare');
  // And the results do matter afterwards.
  assert.notDeepEqual(a.map(r => r.profit), b.map(r => r.profit));
});

test('the AIs receive matches without results, only games that have not kicked off, within 72 hours', () => {
  let seen = 0;
  const spy = { spy: { run(wallet, matches, { now, models, standings }) {
    for (const m of matches) {
      seen++;
      assert.ok(Date.parse(m.commence_time) > now && Date.parse(m.commence_time) <= now + 72 * 3600000);
      assert.ok(!/score|result|winning/i.test(Object.keys(m).join()));
    }
    for (const own of models.records.values()) assert.ok(own.last.every(g => g.date + 3 * 3600000 <= now));
    for (const table of Object.values(standings)) assert.ok(table.rows.every(r => r.played <= 38));
    return [];
  } } };
  run({ games: games(short), seasons: ['2324'], keys: ['spy'], ai: spy });
  assert.ok(seen > 1000);
});

test('tickets settle correctly, wallets never go below zero, and top-ups are not counted as profit', () => {
  for (const refill of [false, true]) {
    for (const r of run({ games: games(short), seasons: ['2324'], keys: ['slips', 'reborn', 'favSingles'], start: 200, refill })) {
      assert.ok(Math.abs(r.balance - r.deposit - r.profit) < 0.01);
      assert.ok(r.balance >= -0.01);
      assert.equal(r.deposit, 200 * (1 + r.refills));
      assert.ok(refill || r.refills === 0);
      assert.equal(r.tickets.filter(t => t.status === 'pending').length, 0);
      for (const t of r.tickets) assert.ok(t.explanation.length > 80);
    }
  }
});

test('every AI in the registry has an explanation for its tickets', () => {
  const leg = { matchTitle: 'A vs B', market: 'h2h', selection: 'A', price: 1.5, marketProbability: 0.64 };
  for (const key of Object.keys(AI)) {
    const text = explainTicket({ source: 'ai', strategy: key, totalOdds: 2.25, stake: 10, selections: [leg, { ...leg, matchTitle: 'C vs D', selection: 'C' }] });
    assert.match(text, /A vs B: A to win at 1\.50/);
    assert.match(text, /break even/);
    assert.ok(!/NaN|undefined/.test(text), key);
  }
  assert.equal(explainTicket({ source: 'manual', selections: [leg] }), '');
});

test('a period starts where it should: earlier games of the same season only train the models', () => {
  const from = Date.UTC(2023, 9, 1);
  const [r] = run({ games: games(short), seasons: ['2324'], keys: ['favSingles'], from });
  assert.ok(r.tickets.length > 5);
  for (const t of r.tickets) for (const s of t.selections) assert.ok(Date.parse(s.matchDate) >= from);
  assert.ok(r.breakEven > 0.5 && r.breakEven < 0.9);
});

test('biggest win, highest odds and biggest loss come from the settled tickets', () => {
  const [r] = run({ games: games(short), seasons: ['2324'], keys: ['rebornScaled'], start: 2000 });
  const settled = r.tickets.filter(t => t.status === 'won' || t.status === 'lost');
  const won = settled.filter(t => t.status === 'won'), lost = settled.filter(t => t.status === 'lost');
  const h = r.highlights;
  assert.equal(h.mostMoney.profit, Math.max(...won.map(t => t.potentialReturn - t.stake)));
  assert.equal(h.highestOdds.totalOdds, Math.max(...won.map(t => t.totalOdds)));
  assert.equal(h.worstLoss.stake, Math.max(...lost.map(t => t.stake)));
  assert.ok(h.mostMoney.legs.every(l => l.won) && h.worstLoss.legs.some(l => !l.won));
  assert.ok(h.worstLoss.legs.every(l => /\d+–\d+/.test(l.result)));
});

test('Liga 1 games decode on their own and keep Romanian names apart from the European leagues', async () => {
  const { decodeSeason } = await import('./simulate.js');
  const row = ['ROU', 29000000, 'Universitatea Craiova', 'Otelul Galati', 6, 0, 1.22, 5.25, 12, 0, 0, null, 0, 0, 1.25, 6, 13, 0, 0, 0, 0, 1.25, 6, 13, 0, 0, 0, 0, 1.27, 6.4, 16, 1.21, 5.56, 10.88];
  const file = { season: '2627', reference: 'Pinnacle', rows: [row] };
  const [g] = decodeSeason(file, ['ROU']);
  assert.equal(g.match.league, 'rou.1'); assert.equal(g.match.sport_title, 'Liga 1 (Romania)');
  assert.equal(g.match.bookmakers[0].markets.length, 1, 'no goals line in the archive');
  assert.equal(decodeSeason(file).length, 0, 'not part of the European leagues');
});
