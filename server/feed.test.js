import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.ODDS_API_KEY = '';
const { getHalfTime, getResults, mergeQuotes } = await import('./feed.js');
const { grade } = await import('../src/services/practice.js');
const { AI, readOptions } = await import('./ai/strategies.js');

const now = Date.parse('2026-11-20T12:00Z');
const fixture = { id: '1', league: '700', home_team: 'Manchester United', away_team: 'Brighton & Hove Albion', homeId: 'a', awayId: 'b',
  commence_time: '2026-11-20T17:00Z', statusName: 'STATUS_SCHEDULED', sport_title: 'English Premier League',
  bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [
    { name: 'Manchester United', price: 2.3 }, { name: 'Draw', price: 3.3 }, { name: 'Brighton & Hove Albion', price: 3.3 }] }] }] };
// Odds API style: slightly different names and kickoff, many books, last_update stamps.
const quote = { commence_time: '2026-11-20T17:00:00Z', home_team: 'Manchester United FC', away_team: 'Brighton and Hove Albion',
  bookmakers: [{ key: 'pinnacle', title: 'Pinnacle', last_update: '2026-11-20T10:30:00Z', markets: [{ key: 'h2h', last_update: '2026-11-20T10:30:00Z', outcomes: [
    { name: 'Manchester United FC', price: 1.95 }, { name: 'Draw', price: 3.6 }, { name: 'Brighton and Hove Albion', price: 4.2 }] }] }] };

test('Odds API events attach to the right fixture with the fixture team names', () => {
  const [m] = mergeQuotes([fixture], [quote, { ...quote, home_team: 'Arsenal', away_team: 'Chelsea' }]);
  assert.equal(m.bookmakers.length, 2);
  const pin = m.bookmakers.find(b => b.title === 'Pinnacle');
  assert.ok(pin.extra);
  assert.deepEqual(pin.markets[0].outcomes.map(o => o.name), ['Manchester United', 'Draw', 'Brighton & Hove Albion']);
  assert.equal(mergeQuotes([fixture], [{ ...quote, commence_time: '2026-11-21T17:00:00Z' }])[0].bookmakers.length, 1, 'a different day does not match');
});

test('extra books reach only the price-comparison AIs, and 90-minute-old quotes still count', () => {
  const [m] = mergeQuotes([fixture], [quote]);
  assert.equal(readOptions(m, now, { includeExtra: false }).length, 3);
  assert.equal(readOptions(m, now).length, 6, 'Pinnacle quote from 1.5 hours ago is accepted');
  const two = [m, { ...m, id: '2', commence_time: '2026-11-20T19:00Z' }];
  const sharp = AI.sharpSingles.run({ deposit: 20000, tickets: [] }, two, { now });
  assert.ok(sharp.length >= 1 && sharp.every(t => t.selections.length === 1 && t.selections[0].bookmaker === 'DraftKings'));
  const fav = AI.favorites.run({ deposit: 20000, tickets: [] }, two, { now, models: null });
  assert.ok(fav.every(t => t.selections.every(s => s.bookmaker === 'DraftKings')), 'Favorites never uses the extra books');
});

test('a match in play or finished carries its score, one to come does not; the list passes to the next process', async () => {
  const { keepMatches, parseEvent, recallMatches, getMatches } = await import('./feed.js');
  const event = (state, name) => ({ id: '1', date: '2026-12-22T19:15Z', uid: 's:600~l:700~e:1', status: { displayClock: "63'", period: 2, type: { state, name } }, competitions: [{ competitors: [
    { homeAway: 'home', score: '1', team: { id: '1', displayName: 'Braga' } }, { homeAway: 'away', score: '2', team: { id: '2', displayName: 'Lazio' } }] }] });
  assert.deepEqual(parseEvent(event('in', 'STATUS_SECOND_HALF')).score, { home: 1, away: 2, clock: "63'", done: false });
  assert.equal(parseEvent(event('post', 'STATUS_FULL_TIME')).score.done, true);
  assert.equal(parseEvent(event('pre', 'STATUS_SCHEDULED')).score, undefined);
  const file = path.join(os.tmpdir(), 'qq-matches-' + process.pid + '.json'), real = globalThis.fetch;
  fs.writeFileSync(file, JSON.stringify({ at: Date.now() - 60000, matches: [{ id: 'kept' }] }));
  globalThis.fetch = async () => { throw new Error('no request expected'); };
  try { recallMatches(file); assert.deepEqual((await getMatches({ maxAge: 5 * 60000 })).map(m => m.id), ['kept']); keepMatches(file); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).matches.length, 1); }
  finally { globalThis.fetch = real; fs.rmSync(file, { force: true }); }
});

test('a match decided in extra time or on penalties settles on its 90 minutes', async t => {
  // Notts County 2-2 Blackpool, 2-3 on penalties (22 Dec 2026), as ESPN lists it: no score per half, only the goals.
  const goal = (team, minute, extra) => ({ scoringPlay: true, team: { id: team }, clock: { displayValue: minute }, ...extra }), so = { shootout: true };
  const event = (id, home, away, details, status = { period: 5, type: { name: 'STATUS_FINAL_PEN', state: 'post', completed: true, detail: 'FT-Pens', shortDetail: 'FT-Pens' } }) => ({ id, uid: 's:600~l:18481~e:' + id, date: '2026-12-22T19:00Z', status,
    competitions: [{ details, competitors: [{ homeAway: 'home', score: home, team: { id: '340', name: 'Notts County' } }, { homeAway: 'away', score: away, team: { id: '346', name: 'Blackpool' } }] }] });
  const aet = { period: 4, type: { name: 'STATUS_FINAL_AET', state: 'post', completed: true, detail: 'AET', shortDetail: 'AET' } };
  const events = [event('real', '2', '2', [goal('340', "32'"), goal('346', "50'"), goal('346', "79'"), goal('340', "90'+4'"), goal('340', "94'", so), goal('346', "94'", so), goal('346', "97'", so)]),
    event('late', '2', '1', [goal('340', "10'"), goal('346', "88'"), goal('340', "105'+1'")], aet), event('nolist', '3', '2', [], aet), event('other', '3', '2', [], aet), event('zeros', '1', '1', [])];
  const page = (home, away) => ({ header: { competitions: [{ competitors: [['home', ...home], ['away', ...away]].map(([homeAway, score, l]) => ({ homeAway, score, linescores: l.map(n => ({ displayValue: String(n) })) })) }] } });
  const pages = { real: page(['2', [1, 1, 0, 0, 2]], ['2', [0, 2, 0, 0, 3]]), nolist: page(['3', [1, 1, 0, 1]], ['2', [0, 2, 0, 0]]), zeros: page(['1', [0, 0, 0, 0, 5]], ['1', [0, 0, 0, 0, 4]]) };
  const real = globalThis.fetch, asked = []; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async url => { asked.push(String(url)); return new Response(JSON.stringify(String(url).includes('summary') ? pages[String(url).split('event=')[1]] : { events })); };
  const { results } = await getResults(['20261222'], new Set(['real', 'late', 'nolist', 'zeros']));
  const score = id => results[id] && [results[id].homeScore, results[id].awayScore, results[id].winningSelection];
  assert.deepEqual(score('real'), [2, 2, 'Draw'], 'penalties do not count');
  assert.deepEqual(score('late'), [1, 1, 'Draw'], 'a goal in extra time does not count');
  assert.deepEqual(score('nolist'), [2, 2, 'Draw'], 'without a list of goals, the match page tells');
  assert.equal(score('other'), undefined, 'nobody has a bet on it: not asked');
  // ESPN writes 0-0 for every period when it does not know them (Cannes 1-1 Le Puy): better no result than a wrong one.
  assert.equal(score('zeros'), undefined); assert.equal(await getHalfTime('zeros'), null);
  assert.equal(asked.filter(u => u.includes('summary')).length, 3);
  // The ticket from the screenshot: goal before half-time, bet at 0-0 in minute 22, first goal in minute 32.
  const [htHome, htAway] = await getHalfTime('real'), leg = { matchId: 'real', market: 'ht_total', side: 'over', line: 0.5, price: 1.72, live: { minute: 22 } };
  assert.equal(results.real.firstGoal, 32);
  assert.equal(grade({ stake: 5, selections: [leg] }, { real: { ...results.real, htHome, htAway } }), 'won');
});

test('the Odds API is asked only for leagues with games soon, within the day\'s share of the month', async () => {
  const { oddsDue } = await import('./feed.js');
  const now = Date.parse('2026-12-24T12:00:00Z'), at = h => new Date(now + h * 3600000).toISOString();
  const sports = ['soccer_epl', 'soccer_spain_la_liga', 'soccer_italy_serie_a'];
  const fixtures = [{ league: '700', commence_time: at(5) }, { league: '730', commence_time: at(20) }, { league: '740', commence_time: at(90) }];
  assert.deepEqual(oddsDue({ sports: {} }, fixtures, { now, sports, reserve: 20 }), ['soccer_epl', 'soccer_italy_serie_a'], 'LaLiga plays in 90 h: no call');
  const fresh = { sports: { soccer_epl: { at: now - 3600000 } } };
  assert.deepEqual(oddsDue(fresh, fixtures, { now, sports, reserve: 20 }), ['soccer_italy_serie_a'], 'asked an hour ago: not yet');
  // 8 days left (24-31 Dec), 36 credits above the reserve: 4 a day, 3 spent already.
  const tight = { sports: {}, month: '2026-12', remaining: 53, day: '2026-12-24', spentToday: 3 };
  assert.deepEqual(oddsDue(tight, fixtures, { now, sports, reserve: 20 }), ['soccer_epl']);
  assert.deepEqual(oddsDue({ ...tight, spentToday: 5 }, fixtures, { now, sports, reserve: 20 }), []);
});
