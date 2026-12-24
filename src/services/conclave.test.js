import test from 'node:test';
import assert from 'node:assert/strict';
import { conclave, findMatch } from './conclave.js';

const NOW = Date.parse('2026-12-04T12:00Z');
const match = { id: 'm1', league: '730', sport_title: 'Serie A', home_team: 'Bologna', away_team: 'AS Roma', homeId: '107', awayId: '104',
  commence_time: '2026-12-04T19:45Z', statusName: 'STATUS_SCHEDULED',
  bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [{ name: 'Bologna', price: 4 }, { name: 'Draw', price: 3.4 }, { name: 'AS Roma', price: 1.87 }] }] }] };
const other = { ...match, id: 'm2', home_team: 'Inter', away_team: 'Genoa', homeId: '110', awayId: '3263' };

test('the match is found from loosely typed names', () => {
  assert.equal(findMatch('roma bologna', [other, match], NOW).id, 'm1');
  assert.equal(findMatch('Bologna vs AS Roma', [other, match], NOW).id, 'm1');
  assert.equal(findMatch('genoa', [other, match], NOW).id, 'm2');
  assert.equal(findMatch('liverpool', [other, match], NOW), null);
});

test('every AI explains itself, and the three outcomes are voted on', () => {
  const insight = { elo: { home: 0.2, draw: 0.22, away: 0.58 }, poisson: { home: 0.16, draw: 0.22, away: 0.62 } };
  const state = { ais: {}, standings: {}, tickets: [] };
  const r = conclave(match, { state, insight, now: NOW });
  assert.ok(r.nobody);
  assert.deepEqual(r.outcomes.map(o => o.side), ['home', 'draw', 'away']);
  assert.ok(r.members.every(m => typeof m.why === 'string' && m.why.length > 10));
  assert.match(r.members.find(m => m.key === 'slips').why, /Inter or Como/);
  assert.match(r.chair.join(' '), /draw/i);
  const picked = conclave(match, { state: { ...state, tickets: [{ source: 'ai', strategy: 'elo', status: 'pending', selections: [{ matchId: 'm1', selection: 'AS Roma' }] }] }, insight, now: NOW });
  assert.equal(picked.nobody, false);
  assert.equal(picked.members.find(m => m.key === 'elo').why, null);
});

test('a whole ticket: every pick must win, the weakest link is named, a lost leg is blamed', async () => {
  const { ticketSitting } = await import('./conclave.js');
  const insight = { elo: { home: 0.2, draw: 0.22, away: 0.58 }, poisson: { home: 0.16, draw: 0.22, away: 0.62 } };
  const ticket = { source: 'ai', strategy: 'favorites', status: 'pending', stake: 2, totalOdds: 3.74, potentialReturn: 7.48, selections: [
    { matchId: 'm1', matchTitle: 'Bologna vs AS Roma', selection: 'AS Roma', side: 'away', market: 'h2h', price: 1.87, matchDate: match.commence_time },
    { matchId: 'x9', matchTitle: 'Old vs Game', selection: 'Old', price: 2, marketProbability: 0.45, matchDate: '2026-12-01T18:00Z' } ] };
  const r = ticketSitting(ticket, { state: { ais: {}, tickets: [] }, insights: { m1: insight }, matches: [match], now: NOW });
  assert.equal(r.units[0].source, 'conclave');
  assert.equal(r.units[1].source, 'market');
  assert.ok(Math.abs(r.before - r.units[0].chance * 0.45) < 1e-9);
  assert.match(r.chair.join(' '), /Every pick must win/);
  const lost = ticketSitting({ ...ticket, status: 'lost', selections: [{ ...ticket.selections[1], result: '0–1' }] },
    { state: { ais: {}, tickets: [] }, matches: [], now: NOW, legOutcome: () => 'lost' });
  assert.match(lost.chair.join(' '), /Old vs Game \(Old, 0-1\) let it down/);
});

test('the chair gives a verdict on a match and on a ticket', async () => {
  const { conclave: sit, ticketSitting, grade } = await import('./conclave.js');
  assert.deepEqual([0.05, 0, -0.08, -0.2].map(grade), ['good', 'fair', 'poor', 'bad']);
  const insight = { elo: { home: 0.2, draw: 0.22, away: 0.58 }, poisson: { home: 0.16, draw: 0.22, away: 0.62 } };
  const m = sit(match, { state: { ais: {}, standings: {}, tickets: [] }, insight, now: NOW });
  assert.ok(['good', 'fair', 'poor', 'bad'].includes(m.ruling.grade) && m.ruling.headline.length > 5);
  const ticket = { source: 'ai', strategy: 'favorites', status: 'pending', stake: 2, totalOdds: 6, potentialReturn: 12, selections: [
    { matchId: 'a', matchTitle: 'A vs B', selection: 'A', price: 2, marketProbability: 0.5, matchDate: '2026-12-09T18:00Z' },
    { matchId: 'b', matchTitle: 'C vs D', selection: 'C', price: 3, marketProbability: 0.25, matchDate: '2026-12-09T18:00Z' } ] };
  const r = ticketSitting(ticket, { state: { ais: {}, tickets: [] }, matches: [], now: NOW });
  assert.equal(r.ruling.grade, 'bad');                    // 0.5 x 0.25 x 6 = 0.75 back per 1 RON
  assert.match(r.ruling.detail, /take out C \(C vs D\)/); // the 3.00 pick at 25% is the costly one
});

test('your own price is graded with the conclave chance', async () => {
  const { priceCheck } = await import('./conclave.js');
  const o = { chance: 0.5, price: 1.9 };
  assert.equal(priceCheck(o, '1,95').grade, 'fair');
  const good = priceCheck(o, '2.10');
  assert.equal(good.grade, 'good'); assert.ok(Math.abs(good.value - 0.05) < 1e-9);
  assert.match(priceCheck(o, '1.80').text, /turns good from about 2\.06/);
  assert.equal(priceCheck(o, 'abc'), null);
});
