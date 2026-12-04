import test from 'node:test';
import assert from 'node:assert/strict';
import { grade, oddsWithoutVoid } from './practice.js';

const win = (home, away, h, a) => ({ homeTeam: home, awayTeam: away, homeScore: h, awayScore: a, winningSelection: h > a ? home : h < a ? away : 'Draw' });

test('a cancelled match counts at odds 1, like at a bookmaker', () => {
  const ticket = { totalOdds: 6.6, selections: [
    { matchId: 'a', selection: 'A', price: 2 },
    { matchId: 'b', selection: 'C', price: 1.5, builderId: 'x', builderPrice: 1.65 },
    { matchId: 'b', market: 'total', side: 'over', line: 1.5, price: 1.1, builderId: 'x', builderPrice: 1.65 },
    { matchId: 'c', selection: 'E', price: 2 },
  ] };
  const results = { a: win('A', 'B', 2, 0), b: { void: true }, c: win('E', 'F', 1, 0) };
  assert.equal(grade(ticket, results), 'won');
  assert.equal(oddsWithoutVoid(ticket, results), 4);                 // 6.6 / 1.65: the whole Bet Builder drops out
  assert.equal(grade(ticket, { ...results, c: win('E', 'F', 0, 1) }), 'lost');
  assert.equal(grade(ticket, { a: { void: true }, b: { void: true }, c: { void: true } }), 'void');
  assert.equal(grade({ totalOdds: 2, selections: [{ matchId: 'a', selection: 'A', price: 2 }] }, { a: { void: true } }), 'void');
});
