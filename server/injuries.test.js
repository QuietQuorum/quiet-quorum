import test from 'node:test';
import assert from 'node:assert/strict';
import { injuryFlags, scoutInjuries, teamKey } from './injuries.js';

const NOW = Date.UTC(2026, 11, 22, 9);
const item = (team, name, type = 'Missing Fixture', hours = 10) => ({ player: { name, type, reason: 'Knee Injury' }, team: { name: team }, fixture: { date: new Date(NOW + hours * 3600000).toISOString() } });

test('club names from both sources meet', () => {
  assert.equal(teamKey('Bayer 04 Leverkusen'), teamKey('Bayer 04 Leverkusen'));
  assert.equal(teamKey('FC Barcelona'), teamKey('Barcelona'));
  assert.equal(teamKey('Atlético Madrid'), teamKey('Atletico Madrid'));
});

test('twice a day it reads the lists and warns about a team missing three players', async () => {
  const state = {}, asked = [];
  const fetchJson = async path => { asked.push(path); return { errors: [], response: path.includes('2026-12-22') ? ['A', 'B', 'C'].map(n => item('Arsenal FC', n)).concat(item('Arsenal FC', 'D', 'Questionable')) : [] }; };
  await scoutInjuries(state, { key: 'k', now: NOW, fetchJson });
  assert.deepEqual(asked, ['/injuries?date=2026-12-22', '/injuries?date=2026-12-23']);
  await scoutInjuries(state, { key: 'k', now: NOW + 3600000, fetchJson });
  assert.equal(asked.length, 2, 'not again within 12 hours');
  const match = { home_team: 'Arsenal', away_team: 'Chelsea', commence_time: new Date(NOW + 10 * 3600000).toISOString() };
  const flags = injuryFlags(state, match);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].side, 'home'); assert.equal(flags[0].severity, 1);
  assert.match(flags[0].text, /miss 3 players.*1 more are doubtful/);
  assert.equal(injuryFlags(state, { ...match, commence_time: new Date(NOW + 72 * 3600000).toISOString() }).length, 0, 'another game of the same team');
});

test('without a key nothing is asked; a plan error is kept', async () => {
  const state = {};
  await scoutInjuries(state, { key: '', now: NOW, fetchJson: async () => { throw new Error('asked'); } });
  const s = await scoutInjuries(state, { key: 'k', now: NOW, fetchJson: async () => ({ errors: { plan: 'Free plans do not have access to this season.' }, response: [] }) });
  assert.match(s.error, /Free plans/);
});

test('the API-Football probe keeps the plan and counts, never the account', async () => {
  const { probeApiFootball } = await import('./injuries.js');
  const state = {};
  const answers = {
    '/status': { errors: [], response: { account: { email: 'x@y.z' }, subscription: { plan: 'Free' }, requests: { current: 5, limit_day: 100 } } },
  };
  const fetchJson = async path => answers[path] || (path.startsWith('/odds') ? { errors: [], results: 2, paging: { total: 1 }, response: [{ bookmakers: [{ name: 'Bet365' }, { name: 'Betano' }] }] }
    : path.startsWith('/leagues') ? { errors: [], response: [{ seasons: [{ year: 2026, coverage: { odds: true, injuries: false, standings: true, predictions: true, fixtures: { lineups: true, statistics_fixtures: false } } }] }] }
    : { errors: { plan: 'Free plans do not have access to this season.' } });
  const p = await probeApiFootball(state, { key: 'k', now: Date.parse('2026-12-24T12:00:00Z'), fetchJson });
  assert.equal(p.plan, 'Free'); assert.equal(p.perDay, 100); assert.equal(p.season, 2026);
  assert.deepEqual(p.rou.bookmakers, ['Bet365', 'Betano']); assert.equal(p.rou.coverage.odds, true);
  assert.match(p.epl.fixturesError, /Free plans/);
  assert.ok(!JSON.stringify(p).includes('x@y.z'), 'no account details');
  assert.equal(await probeApiFootball(state, { key: 'k', fetchJson: () => { throw new Error('asked again'); } }), p, 'once per version');
});
