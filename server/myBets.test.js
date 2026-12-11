import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMyBets, readPick, toTickets } from './myBets.js';
import { legOutcome } from '../src/services/betAnalysis.js';
import { ticketProfit } from '../src/services/aiStats.js';

const leg = (o) => ({ date: '2026-11-17', time: '21:45', league: 'Internationals', home: 'Bosnia', away: 'Romania', score: '2-1', builder: 'No', ...o });
const list = [
  { id: '8951-ZVSE71', placed: '2026-11-17', time: '19:42', stake: 19.6, odds: 5.91, status: 'Lost', payout: null, legs: [
    leg({ market: 'Final (1X2)', pick: '2', odds: 3.25, result: 'Lost', sels: [{ pick: '2', market: 'Final', result: 'Lost' }] }),
    leg({ home: 'Israel', away: 'Austria', score: '1-1', pick: '2', odds: 1.82, result: 'Lost', sels: [{ pick: '2', market: 'Final', result: 'Lost' }] })] },
  { id: '8953-Z76GG6', placed: '2026-11-22', time: '13:34', stake: 25, odds: 1.5, status: 'Won', payout: 40, legs: [
    leg({ home: 'Braga', away: 'KuPS', score: '', market: 'Bet Builder', odds: 1.5, result: 'Won',
      sels: [{ pick: '1', market: 'Final', result: null }, { pick: 'Peste 1.5', market: 'Total goluri', result: null }] })] },
  { id: '8950-Z2HFK6', placed: '2026-11-29', time: '20:00', stake: 50, odds: 5.15, status: 'Cashed out', payout: 10.42, legs: [
    leg({ home: 'A', away: 'B', score: '', pick: '1', odds: 5.15, result: null, sels: [{ pick: '1', market: 'Final', result: null }] })] },
];

test('Superbet picks map to the engine markets', () => {
  assert.equal(readPick('X2', 'Șansă dublă', 'A', 'B').side, 'drawAway');
  assert.deepEqual(readPick('Peste 2.5', 'Total goluri', 'A', 'B'), { market: 'total', side: 'over', line: 2.5, selection: 'Total goals - over 2.5' });
  assert.equal(readPick('B', 'Pauză sau Final', 'A', 'B').team, 'away');
  assert.equal(readPick('Peste 1.5', 'Total goluri A', 'A', 'B').market, 'team_total');
  assert.equal(readPick('SC-1', 'Final - Super Cota', 'A', 'B').side, 'home');
  assert.equal(readPick('Raphinha', 'Jucătorul înscrie', 'A', 'B').market, 'special');
});

test('tickets keep their money, results and builders', () => {
  const [lost, won, cashed] = toTickets(list);
  assert.equal(lost.id, 'superbet-8951-ZVSE71');
  assert.equal(ticketProfit(lost), -19.6);
  assert.equal(lost.datePlaced, '2026-11-17T17:42:00.000Z');
  assert.deepEqual(lost.selections.map(legOutcome), ['lost', 'lost']);
  assert.equal(ticketProfit(won), 15);
  assert.equal(won.selections.length, 2);
  assert.ok(won.selections.every(s => s.builderId === 'b0' && legOutcome(s) === 'won'));
  assert.ok(cashed.cashedOut);
  assert.equal(Number(ticketProfit(cashed).toFixed(2)), -39.58);
});

test('each ticket is added once, online only', () => {
  const state = { tickets: [], ais: { manual: { season: 3 } } };
  assert.equal(applyMyBets(state, { list, online: false }).length, 0);
  assert.equal(applyMyBets(state, { list, online: true }).length, 3);
  assert.equal(applyMyBets(state, { list, online: true }).length, 0);
  assert.ok(state.tickets.every(t => t.season === 3 && t.source === 'manual' && t.status !== 'pending'));
});
