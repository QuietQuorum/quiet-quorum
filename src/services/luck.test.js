import test from 'node:test';
import assert from 'node:assert/strict';
import { luckCheck, luckVerdict } from './luck.js';

const ticket = (status, stake, odds) => ({ status, stake, totalOdds: odds, potentialReturn: stake * odds });

test('fair coin flips: expected zero, an average result is not called luck', () => {
  const tickets = Array.from({ length: 200 }, (_, i) => ticket(i % 2 ? 'won' : 'lost', 10, 2));
  const l = luckCheck(tickets, () => 0.5);
  assert.equal(l.profit, 0);
  assert.equal(l.expected, 0);
  assert.ok(l.asGood > 0.4 && l.asGood < 0.6);
  assert.equal(l.withoutBest, -60, 'three wins of +10 become losses of 10');
  assert.match(luckVerdict(l), /luck can explain it/);
});

test('one lucky long shot carries the profit', () => {
  const tickets = [ticket('won', 10, 40), ...Array.from({ length: 20 }, () => ticket('lost', 10, 40))];
  const l = luckCheck(tickets, () => 0.02, { best: 1 });
  assert.equal(l.profit, 190);
  assert.equal(l.withoutBest, -210);
  assert.ok(l.expected < 0);
  assert.match(luckVerdict(l), /depends on its 1 luckiest/);
  assert.equal(luckCheck([], () => 0.5), null);
  assert.deepEqual(luckCheck(tickets, () => 0.02, { best: 1 }), l, 'the same tickets give the same answer');
});

test('far better than the chances say is flagged', () => {
  const tickets = Array.from({ length: 100 }, (_, i) => ticket(i < 80 ? 'won' : 'lost', 10, 2));
  const l = luckCheck(tickets, () => 0.5);
  assert.ok(l.asGood < 0.01);
  assert.match(luckVerdict(l), /fewer than 1 in 100/);
});
