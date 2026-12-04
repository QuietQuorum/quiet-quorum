import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, renderHtml, verdict } from './test-report.js';

const leg = (price, prob) => ({ matchId: 'm' + Math.random(), matchDate: '2026-11-20T18:00Z', price, marketProbability: prob, closingPrice: price * 0.97 });
const ticket = (strategy, status, stake = 10, price = 2) => ({ id: Math.random().toString(36), source: 'ai', strategy, season: 1, status, stake, totalOdds: price,
  potentialReturn: stake * price, datePlaced: '2026-11-20T10:00:00Z', settledAt: '2026-11-20T20:00:00Z', selections: [leg(price, 0.48)] });

test('the report ranks AIs by profit and compares them with the long tests', () => {
  const data = { generatedAt: '2026-12-04T12:00:00Z', state: {
    test: { days: 30, start: Date.parse('2026-11-19T12:00:00Z') },
    ais: { sharpSingles: { season: 1, deposit: 20000 }, elo: { season: 1, deposit: 20000 } },
    tickets: [ticket('sharpSingles', 'won'), ticket('sharpSingles', 'lost', 5), ticket('elo', 'lost'), { ...ticket('elo', 'won'), source: 'council' }] } };
  const r = buildReport(data, Date.parse('2026-12-04T12:00:00Z'));
  assert.deepEqual(r.rows.map(x => x.key), ['sharpSingles', 'elo']);
  assert.equal(r.rows[0].stats.profit, 5);
  assert.equal(r.rows[1].stats.profit, -10);          // the council ticket is not the AI's own
  assert.equal(r.rows[1].backtest.roi, -0.387);
  assert.equal(r.test.day, 16);
  assert.match(renderHtml(r), /Day 16 of 30/);
});

test('final suggestions are cautious: few tickets are only watched', () => {
  const row = (over) => ({ backtest: { roi: -0.2 }, luck: { asGood: 0.5 }, stats: { settled: 40, balance: 150, deposit: 200, roi: -0.1, clv: null, clvCount: 0, ...over } });
  assert.equal(verdict(row({ settled: 3 })).call, 'watch');
  assert.equal(verdict(row({ balance: 10 })).call, 'retire');
  assert.equal(verdict(row({ clv: 0.03, clvCount: 30 })).call, 'keep');
  assert.equal(verdict(row({})).call, 'retire');
  assert.equal(verdict({ ...row({}), backtest: { roi: -0.02 } }).call, 'change');
});
