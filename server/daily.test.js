import test from 'node:test';
import assert from 'node:assert/strict';
import { readOptions } from './ai/strategies.js';
import { AIS } from '../src/services/aiCatalog.js';
import { DAILY, dailyState, finalChecks, holdDaily } from './daily.js';
import { priceMove, recordPrices, regulars, scoutReport, scoutState } from './scouts.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const HOUR = 3600000, MIN = 60000;

function match(id, home, away, hours, prices, open) {
  return { id, home_team: home, away_team: away, homeId: id + 'h', awayId: id + 'a', league: '700', sport_title: 'English Premier League',
    commence_time: new Date(NOW + hours * HOUR).toISOString(), statusName: 'STATUS_SCHEDULED',
    bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [
      { name: home, price: prices[0], open: open?.[0] }, { name: 'Draw', price: prices[1], open: open?.[1] }, { name: away, price: prices[2], open: open?.[2] }] }] },
      // A second book a little higher on the home side, so the price hunters (a third family) can speak.
      { title: 'Bet365', markets: [{ key: 'h2h', outcomes: [{ name: home, price: +(prices[0] * 1.04).toFixed(2) }, { name: 'Draw', price: prices[1] }, { name: away, price: prices[2] }] }] }] };
}
const fresh = () => ({ ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1 }])), tickets: [] });
const models = { homeLeague: new Map(), records: new Map(), elo: { ratings: new Map(), games: new Map(), curve: {} }, leagues: new Map() };

test('the price scout records moves and warns when a favourite drifts', () => {
  const state = fresh();
  const m = match('a', 'Arsenal', 'Burnley', 5, [1.6, 4.2, 5.8], [1.4, 4.8, 8]);
  recordPrices(state, [m], { now: NOW });
  recordPrices(state, [m], { now: NOW + 15 * MIN });          // unchanged: no new point
  assert.equal(scoutState(state).prices.a.pts.length, 1);
  const move = priceMove(scoutState(state).prices.a);
  assert.ok(move.home.change < -0.06, 'Arsenal went from 1.40 to 1.60');
  const flags = scoutReport(state, m).flags;
  assert.ok(flags.some(f => f.kind === 'drift' && f.side === 'home' && f.severity === 2));
  assert.ok(flags.some(f => f.kind === 'steam' && f.side === 'away'));
  assert.match(flags.find(f => f.kind === 'drift').lab, /past games like this/);
});

test('regulars are the players who started 3 of the last 5, and missing ones are reported', () => {
  const state = fresh(), s = scoutState(state);
  const xi = extra => [...Array.from({ length: 10 }, (_, i) => ['p' + i, 'Player ' + i]), extra];
  s.teams.t = { xis: [1, 2, 3, 4, 5].map(n => ({ ev: 'e' + n, at: NOW - n * 86400000 * 4, xi: xi(['x' + n, 'Sub ' + n]) })) };
  const regs = regulars(s, 't', NOW);
  assert.equal(regs.length, 10);
  s.lineups.a = { k: NOW + HOUR, at: NOW, home: { regulars: 10, missing: ['Player 1', 'Player 2', 'Player 3', 'Player 4'] }, away: { regulars: 10, missing: [] } };
  const flags = scoutReport(state, match('a', 'Arsenal', 'Burnley', 1, [1.5, 4, 6])).flags;
  assert.ok(flags.some(f => f.kind === 'lineup' && f.side === 'home' && f.severity === 2 && /4 of their 10 regulars/.test(f.text)));
});

test('the daily council meets once a day, then bets only after the final check', async () => {
  const state = fresh();
  const matches = [match('a', 'Arsenal', 'Burnley', 3, [1.33, 6, 11]), match('b', 'Liverpool', 'Luton', 6, [1.4, 5.5, 9]),
    match('c', 'Chelsea', 'Fulham', 8, [1.55, 4.6, 6.2]), match('d', 'Everton', 'Spurs', 30, [1.5, 4.4, 7]), match('e', 'Wolves', 'Leeds', 50, [1.5, 4.4, 7])];
  const ctx = { now: NOW, matches, models, standings: {}, tips: null, readOptions };
  recordPrices(state, matches, { now: NOW });
  const meeting = await holdDaily(state, ctx);
  assert.equal(meeting.day, '2026-12-02');
  assert.equal(meeting.chair, 'rules');
  assert.ok(meeting.picks.length >= 2);
  assert.ok(!meeting.picks.some(p => p.matchId === 'e'), 'only until 10:00 UTC two days on');
  assert.ok(meeting.picks.every(p => p.debate.length >= 2 && ['back', 'wait', 'skip'].includes(p.verdict)));
  assert.equal(await holdDaily(state, { ...ctx, now: NOW + HOUR }), null, 'once a day');
  // 30 minutes before Arsenal: no line-ups yet, so it waits.
  assert.deepEqual(await finalChecks(state, { ...ctx, now: NOW + 3 * HOUR - 30 * MIN }), []);
  // 15 minutes before: decides on what it knows.
  const bets = await finalChecks(state, { ...ctx, now: NOW + 3 * HOUR - 15 * MIN });
  const pick = meeting.picks.find(p => p.matchId === 'a');
  assert.equal(pick.final.decision, 'back');
  const single = bets.find(t => t.tier === 'single' && t.source === 'daily');
  assert.ok(single && single.stake >= 6 && single.stake <= 20, 'the AIs vote 3% to 10% of 200 RON');
  assert.ok(single.stakeVotes.length > 0 && single.stakeVotes.every(v => v.stake >= 6 && v.stake <= 20));
  assert.ok(bets.every(t => t.selections[0].matchId === 'a' || t.tier !== 'single'));
  assert.equal(dailyState(state).meetings[0].tickets.main !== null, bets.some(t => t.tier === 'main'));
  // Liverpool drifts hard before its final check: dropped.
  const drifted = matches.map(m => m.id === 'b' ? match('b', 'Liverpool', 'Luton', 6, [1.75, 4.2, 4.6]) : m);
  await finalChecks(state, { ...ctx, matches: drifted, now: NOW + 6 * HOUR - 15 * MIN });
  const lfc = meeting.picks.find(p => p.matchId === 'b');
  if (lfc && lfc.verdict !== 'skip') { assert.equal(lfc.final.decision, 'skip'); assert.match(lfc.final.reason, /moved \d+ points against/); }
  assert.ok(DAILY.single.share === 0.05 && DAILY.days === 2);
});

test('the Groq chair decides, but what it makes up is not shown', async t => {
  const { config } = await import('./config.js'), { GROQ } = await import('./groq.js'), saved = { key: config.groqKey, gap: GROQ.gap, fetch: globalThis.fetch };
  t.after(() => { config.groqKey = saved.key; GROQ.gap = saved.gap; globalThis.fetch = saved.fetch; });
  config.groqKey = 'test'; GROQ.gap = 0;
  let lie = true; const asked = [];
  globalThis.fetch = async (url, init) => {
    const f = JSON.parse(JSON.parse(init.body).messages[1].content), who = f.votes?.[0].ai; asked.push(f);
    const content = JSON.stringify(f.morning ? { decision: 'skip', reason: 'Juventus lost 9-0 last week.' } : lie ? { debate: [{ who, text: 'It is 97% safe.' }, { who, text: 'They won 9-0 last time.' }], verdict: 'skip', reason: 'The price fell to 4.44.', watch: 'Juventus.' }
      : { debate: [{ who, text: 'I back ' + f.match.split(' vs ')[0] + ' at ' + f.price + '.' }, { who, text: 'It needs ' + f.chanceThePriceNeeds + '.' }, { who, text: 'It is 97% safe.' }], verdict: 'wait', reason: 'The council says ' + f.councilChance + '.', watch: 'The line-ups.' });
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 1 } }));
  };
  const matches = [match('a', 'Arsenal', 'Burnley', 3, [1.33, 6, 11]), match('b', 'Liverpool', 'Luton', 6, [1.4, 5.5, 9]), match('c', 'Chelsea', 'Fulham', 8, [1.55, 4.6, 6.2])];
  const ctx = { now: NOW, matches, models, standings: {}, tips: null, readOptions }, lying = fresh(), honest = fresh();
  for (const p of (await holdDaily(lying, ctx)).picks) {
    assert.equal(p.verdict, 'skip', 'the decision stays'); assert.ok(p.debate.length >= 2);
    assert.ok(!/97%|9-0|4\.44|Juventus/.test(JSON.stringify([p.debate, p.reason, p.watch])), JSON.stringify(p.debate)); assert.equal(p.reason, 'The chair is not convinced.');
  }
  lie = false;
  const picks = (await holdDaily(honest, ctx)).picks;
  for (const p of picks) { assert.equal(p.debate.length, 2, 'the two true lines'); assert.match(p.reason, /^The council says \d+%/); }
  await finalChecks(honest, { ...ctx, now: NOW + 3 * HOUR - 15 * MIN });
  const final = dailyState(honest).meetings[0].picks.find(p => p.matchId === 'a').final;
  assert.ok(asked.some(f => f.morning)); assert.deepEqual([final.decision, final.reason], ['skip', 'The chair is no longer convinced.']);
});
