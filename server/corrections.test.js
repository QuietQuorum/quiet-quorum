import test from 'node:test';
import assert from 'node:assert/strict';
import { correctExtended, correctionReport } from './corrections.js';

const NOW = Date.parse('2026-12-23T18:00:00Z'), KICK = '2026-12-02T19:45:00Z', SETTLED = '2026-12-05T20:00:00.000Z';
const TEAMS = { lev: ['Bayer Leverkusen', 'RB Leipzig'], nap: ['Napoli', 'Fiorentina'], ok: ['Inter', 'Lazio'], off: ['Fog', 'Snow'] };
const result = (id, h, a, extra = { extended: true, firstGoal: 17 }) => ({ homeTeam: TEAMS[id][0], awayTeam: TEAMS[id][1], homeScore: h, awayScore: a, winningSelection: h > a ? TEAMS[id][0] : h < a ? TEAMS[id][1] : 'Draw', ...extra });
const leg = (id, side, price, res = 'cancelled', extra = {}) => ({ matchId: id, matchTitle: TEAMS[id].join(' vs '), teams: TEAMS[id], matchDate: KICK, market: 'h2h', side, selection: side === 'draw' ? 'Draw' : TEAMS[id][side === 'home' ? 0 : 1], price, result: res, ...extra });
const ticket = (id, status, legs, extra = {}) => { const odds = Math.round(legs.reduce((p, l) => p * l.price, 1) * 100) / 100; return { id, source: 'ai', strategy: 'elo', status, stake: 10, totalOdds: odds, potentialReturn: Math.round(odds * 1000) / 100, selections: legs, matchDate: KICK, settledAt: SETTLED, ...extra }; };
// Leverkusen 3-3 Leipzig after 90 minutes, Napoli 1-1 Fiorentina; "off" was really cancelled, "ok" ended normally.
const RESULTS = { lev: result('lev', 3, 3), nap: result('nap', 1, 1), ok: result('ok', 2, 0, { firstGoal: 5 }) };
const feed = (over = {}) => ({ now: NOW, halfTime: async () => [2, 1], results: async ([day]) => ({ checked: new Set([day]), results: day === '20261202' ? RESULTS : {} }), ...over });

test('tickets refunded after extra time are graded on 90 minutes, the others stay as they are', async () => {
  const state = { tickets: [
    ticket('single', 'void', [leg('lev', 'home', 2)]),
    ticket('draw', 'void', [leg('nap', 'draw', 3.4)]),
    ticket('double', 'won', [leg('ok', 'home', 1.5, '2–0'), leg('nap', 'draw', 3)], { totalOdds: 1.5, potentialReturn: 15, originalOdds: 4.5, originalReturn: 45 }),
    ticket('fell', 'won', [leg('ok', 'home', 1.5, '2–0'), leg('lev', 'home', 2)], { totalOdds: 1.5, potentialReturn: 15, originalOdds: 3, originalReturn: 30 }),
    ticket('mixed', 'won', [leg('ok', 'home', 1.5, '2–0'), leg('nap', 'draw', 3), leg('off', 'home', 2)], { totalOdds: 1.5, potentialReturn: 15, originalOdds: 9, originalReturn: 90 }),
    ticket('goal', 'void', [leg('lev', 'over', 1.7, 'cancelled', { market: 'ht_total', side: 'over', line: 0.5, live: { minute: 10 } })]),
    ticket('early', 'void', [leg('lev', 'over', 1.7, 'cancelled', { market: 'ht_total', side: 'over', line: 0.5, live: { minute: 16 } })]),
    ticket('really off', 'void', [leg('off', 'home', 2)]),
    ticket('lost anyway', 'lost', [leg('ok', 'away', 4, '2–0'), leg('nap', 'draw', 3)]),
    ticket('bookmaker', 'void', [leg('lev', 'home', 2, 'cancelled', { settled: 'void' })]),
    ticket('open', 'pending', [leg('lev', 'home', 2, undefined)])] };
  const untouched = JSON.stringify(['really off', 'bookmaker', 'open'].map(id => state.tickets.find(t => t.id === id)));
  const done = await correctExtended(state, feed()), t = id => state.tickets.find(x => x.id === id), brief = id => [t(id).status, t(id).totalOdds, t(id).potentialReturn];
  assert.deepEqual(brief('single'), ['lost', 2, 20]);
  assert.deepEqual(brief('draw'), ['won', 3.4, 34]);
  assert.deepEqual(brief('double'), ['won', 4.5, 45], 'the full odds again'); assert.equal(t('double').originalOdds, undefined);
  assert.deepEqual(t('double').correctedFrom, { status: 'won', totalOdds: 1.5, potentialReturn: 15, legs: ['2–0', 'cancelled'] });
  assert.equal(t('fell').status, 'lost');
  assert.deepEqual([...brief('mixed'), t('mixed').originalOdds], ['won', 4.5, 45, 9], 'the match that was really off still counts as 1');
  assert.equal(t('goal').status, 'won'); assert.equal(t('early').status, 'void', 'the goal came too soon after a live bet');
  assert.deepEqual([t('lost anyway').status, t('lost anyway').selections[1].result], ['lost', '1–1']);
  assert.equal(JSON.stringify(['really off', 'bookmaker', 'open'].map(t)), untouched);
  assert.ok(state.tickets.every(x => x.settledAt === SETTLED), 'the day it was settled stays');
  assert.deepEqual([t('single').selections[0].result, t('single').corrected], ['3–3', new Date(NOW).toISOString()]);
  const job = state.corrections.extended;
  // -10 +24 +30 -15 +30 +7
  assert.deepEqual([job.done, job.tickets, job.change], [true, 8, 66]);
  const report = correctionReport(done, x => x.strategy);
  assert.equal(report.title, '6 tickets corrected'); assert.match(report.body, /elo: 2 picks, won at better odds, \+30\.00 RON/); assert.match(report.body, /Together: \+66\.00 RON$/);
  assert.equal(await correctExtended(state, feed({ results: () => { throw new Error('asked again'); } })), null, 'runs once');
});

test('a failed download is tried again later, without counting anything twice', async () => {
  const state = { tickets: [ticket('a', 'void', [leg('nap', 'draw', 3)]), ticket('b', 'void', [leg('lev', 'over', 1.7, 'cancelled', { market: 'ht_total', side: 'over', line: 0.5 })])] };
  await correctExtended(state, feed({ results: async () => ({ checked: new Set(), results: {} }) }));
  assert.deepEqual([state.tickets[0].status, state.corrections.extended.done], ['void', undefined]);
  await correctExtended(state, feed({ halfTime: async () => undefined }));
  assert.deepEqual(state.tickets.map(t => t.status), ['won', 'void']); assert.equal(state.corrections.extended.tickets, 1);
  const last = await correctExtended(state, feed());
  assert.deepEqual([state.tickets.map(t => t.status), last.tickets.length, state.corrections.extended.tickets, state.corrections.extended.done], [['won', 'won'], 1, 2, true]);
  assert.equal(correctionReport({ tickets: [] }, String), null);
});

test('the council\'s picks and the bets it sent follow', async () => {
  const pick = (id, matchId, side, res) => ({ id, matchId, side, kickoff: KICK, result: res });
  const sent = (id, legs, res) => ({ id, verdict: 'sent', odds: 4, result: { at: SETTLED, ...res }, legs: legs.map(pickId => ({ pickId, price: 2 })), scores: [] });
  const state = { tickets: [], daily: { meetings: [{ picks: [pick('p1', 'lev', 'home', { void: true }), pick('p2', 'ok', 'home', { won: true, score: '2–0' }), pick('p3', 'off', 'home', { void: true })] }],
    messages: [sent('m1', ['p1', 'p2'], { status: 'won', odds: 2 }), sent('m2', ['p3'], { status: 'void' })], sentBets: [{ id: 'm1', status: 'won', odds: 2 }, { id: 'm2', status: 'void', odds: 4 }] } };
  const done = await correctExtended(state, feed());
  assert.equal(done.picks, 1); assert.deepEqual(state.daily.meetings[0].picks.map(p => p.result), [{ won: false, score: '3–3' }, { won: true, score: '2–0' }, { void: true }]);
  assert.deepEqual(state.daily.messages.map(m => [m.result.status, m.result.at]), [['lost', SETTLED], ['void', SETTLED]]); assert.deepEqual(state.daily.sentBets.map(b => b.status), ['lost', 'void']);
});
