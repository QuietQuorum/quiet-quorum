import { test } from 'node:test';
import assert from 'node:assert/strict';
import { birth, breed, describe, TRAITS, tidy } from './nursery.js';
import { bred } from './ai/bred.js';
import { aiPick, openWeek, score, settleGame, submitPicks, weekOf, weekTable } from './game.js';
import { rulesPress, story } from './press.js';
import { derbies } from '../src/services/derbies.js';
import { computeAwards } from '../src/services/awards.js';
import { AIS, AI_GROUPS } from '../src/services/aiCatalog.js';

const DAY = 86400000, HOUR = 3600000;
const NOW = Date.parse('2026-12-24T10:00:00Z');   // a Thursday
const match = (id, home, draw, away, hoursAhead, league = '700') => ({ id, league, sport_title: 'English Premier League', home_team: 'H' + id, away_team: 'A' + id, homeId: 'h' + id, awayId: 'a' + id,
  commence_time: new Date(NOW + hoursAhead * HOUR).toISOString(), statusName: 'STATUS_SCHEDULED',
  bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [{ name: 'H' + id, price: home }, { name: 'Draw', price: draw }, { name: 'A' + id, price: away }] }] }] });
const leg = (id, selection, price, result, extra = {}) => ({ matchId: id, matchTitle: 'H' + id + ' vs A' + id, teams: ['H' + id, 'A' + id], selection, price, market: 'h2h', matchDate: new Date(NOW - DAY).toISOString(), result, ...extra });
let n = 0;
const ticket = (strategy, status, stake, odds, selections, extra = {}) => ({ id: 't' + (++n), source: 'ai', strategy, status, stake, totalOdds: odds, potentialReturn: stake * odds, season: 1,
  datePlaced: new Date(NOW - 2 * DAY).toISOString(), settledAt: status === 'pending' ? undefined : new Date(NOW - HOUR).toISOString(), selections: selections || [leg('m' + n, 'Hm' + n, odds, '2-0')], ...extra });

test('every original AI has traits that survive tidying unchanged in kind', () => {
  for (const key of Object.keys(AIS)) assert.ok(TRAITS[key], key + ' has traits');
  for (const [key, g] of Object.entries(TRAITS)) {
    const t = tidy(g);
    assert.ok(t.lo < t.hi && t.legs[0] <= t.legs[1] && t.share > 0, key);
    assert.match(describe(t), /wallet/);
  }
});

test('a newborn takes each trait group from one of its parents, the same way every time', () => {
  const parents = [{ key: 'sharpSingles', weight: 30, genome: TRAITS.sharpSingles }, { key: 'favorites', weight: 10, genome: TRAITS.favorites }];
  const a = breed(parents, 'seed-1'), b = breed(parents, 'seed-1');
  assert.deepEqual(a, b, 'seeded');
  for (const [gene, key] of Object.entries(a.from)) assert.ok(['sharpSingles', 'favorites'].includes(key), gene);
  if (a.from.picks === 'favorites') assert.equal(a.genome.pick, 'favourite'); else assert.equal(a.genome.pick, 'value');
  const many = Array.from({ length: 200 }, (_, i) => breed(parents, 's' + i).from.picks);
  assert.ok(many.filter(k => k === 'sharpSingles').length > 110, 'the bigger winner passes on more often');
});

test('a birth needs a winner, joins the catalog and its family, and the weakest of too many retires', () => {
  const state = { ais: {}, tickets: [] };
  assert.equal(birth(state, [{ key: 'elo', profit: -5, settled: 9 }], NOW, 1).born, null);
  const rows = [{ key: 'skeptic', profit: 40, settled: 12 }, { key: 'favSingles', profit: 12, settled: 30 }, { key: 'unhinged', profit: 90, settled: 3 }];
  const { born } = birth(state, rows, NOW, 1);
  assert.equal(born.key, 'nb1');
  assert.deepEqual(born.parents.map(p => p.key), ['skeptic', 'favSingles'], 'unhinged has too few tickets to count');
  assert.equal(AIS.nb1.name, born.name);
  assert.ok(AI_GROUPS.find(g => g.key === 'newborns').ais.includes('nb1'));
  for (let i = 0; i < 6; i++) birth(state, [...rows, { key: 'nb1', profit: -50, settled: 10 }], NOW + i, 2 + i);
  assert.ok(state.nursery.born.find(b => b.key === 'nb1').retired, 'the weakest newborn makes room');
  assert.equal(state.nursery.born.filter(b => !b.retired).length, 6);
  // A newborn of newborns is one generation further on.
  const child = birth(state, [{ key: 'nb2', profit: 20, settled: 8 }], NOW, 9).born;
  assert.equal(child.generation, 2);
});

test('a newborn bets with its traits: favourites in range, singles when its ticket shape says so', () => {
  const genome = tidy({ ...TRAITS.favSingles, check: false });
  const run = bred(genome, 'nbX');
  const matches = [match('a', 1.4, 4.5, 8, 20), match('b', 2.6, 3.2, 2.8, 20), match('c', 1.3, 5.5, 10, 30)];
  const tickets = run({ deposit: 20000, tickets: [] }, matches, { now: NOW, models: null });
  assert.ok(tickets.length >= 1);
  for (const t of tickets) {
    assert.equal(t.selections.length, 1);
    assert.equal(t.strategy, 'nbX');
    assert.ok(t.selections[0].price >= genome.lo && t.selections[0].price <= genome.hi);
  }
  assert.ok(!tickets.some(t => t.selections[0].matchId === 'b'), 'no favourite there');
});

test('the weekly game opens on Thursday with weekend matches, scores fair odds and only counts picks before kick-off', async () => {
  const state = { ais: { favorites: {}, unhinged: {}, elo: {} }, tickets: [] };
  const monday = Date.parse(weekOf(NOW) + 'T00:00:00Z');
  const hours = ms => (ms - NOW) / HOUR;
  const fixtures = Array.from({ length: 12 }, (_, i) => match('g' + i, 1.5 + i * 0.1, 3.8, +(1 / (1.06 - 1 / (1.5 + i * 0.1) - 1 / 3.8)).toFixed(2), hours(monday + 4 * DAY + (i + 1) * 3 * HOUR), i < 4 ? '700' : '740'));
  fixtures.push(match('early', 1.5, 4, 6, 5));   // before Friday: not in the slate
  const week = openWeek(state, fixtures, { now: NOW });
  assert.equal(week.slate.length, 6, 'three per league at most');
  assert.ok(!week.slate.some(m => m.matchId === 'early'));
  assert.equal(openWeek(state, fixtures, { now: NOW + HOUR }), null, 'once a week');
  const first = week.slate[0];
  assert.equal(week.ai.favorites[first.matchId], 'home');
  assert.equal(week.ai.unhinged[first.matchId], 'draw', 'Unhinged takes the longest price with a 22%+ chance');
  assert.equal(submitPicks(state, { week: week.id, picks: { [first.matchId]: 'draw', [week.slate[1].matchId]: 'home' }, at: Date.parse(week.slate[1].kickoff) + 1 }), 0, 'too late for both');
  assert.equal(submitPicks(state, { week: week.id, picks: { [first.matchId]: 'draw' }, at: NOW }), 1);
  const results = async () => Object.fromEntries(week.slate.map((m, i) => [m.matchId, i === 0 ? { homeScore: 1, awayScore: 1 } : { homeScore: 2, awayScore: 0 }]));
  const done = await settleGame(state, { now: monday + 9 * DAY, results });
  assert.equal(done.length, 1);
  const you = score(week, week.you);
  assert.equal(you.right, 1);
  assert.equal(you.points, first.points[1], 'a right pick is worth its fair odds');
  assert.equal(weekTable(week)[0].key, 'favorites', 'five favourites came in');
});

test('aiPick follows each AI\'s style', () => {
  const m = { fair: [0.5, 0.27, 0.23], price: [1.9, 3.5, 4.1], model: { elo: [0.3, 0.3, 0.4], poisson: [0.45, 0.3, 0.25] } };
  const state = { ais: {} };
  assert.equal(aiPick(state, 'favorites', m), 'home');
  assert.equal(aiPick(state, 'elo', m), 'away');
  assert.equal(aiPick(state, 'unhinged', m), 'away');
});

test('press: the right story for a ticket, and an answer in character', () => {
  const big = ticket('favorites', 'won', 30, 2, undefined);
  assert.equal(story(big), 'win');
  const heart = ticket('slips', 'lost', 10, 6, [leg('p', 'Hp', 1.5, '2-0'), leg('q', 'Hq', 2, '1-0'), leg('r', 'Hr', 2, '0-1')]);
  assert.equal(story(heart), 'heartbreak');
  assert.equal(story(ticket('elo', 'lost', 5, 2)), null, 'a small loss is no story');
  const conf = rulesPress(heart, 'heartbreak', { rival: 'skeptic', relation: -4, division: 2 });
  assert.equal(conf.qa.length, 3);
  assert.match(conf.qa[0].q + conf.headline, /Hr vs Ar|One leg|got away|let you down/);
});

test('derbies: AIs on different outcomes of the same match, with the winning camp once played', () => {
  const day = (h) => new Date(NOW + h * HOUR).toISOString();
  const tickets = [
    ticket('favorites', 'pending', 5, 1.5, [leg('d', 'Hd', 1.5, undefined, { matchDate: day(5) })]),
    ticket('unhinged', 'pending', 5, 6, [leg('d', 'Ad', 6, undefined, { matchDate: day(5) })]),
    ticket('skeptic', 'won', 5, 4, [leg('e', 'Draw', 4, '1-1', { matchDate: day(-30) })]),
    ticket('elo', 'lost', 5, 1.8, [leg('e', 'He', 1.8, '1-1', { matchDate: day(-30) })]),
    ticket('poisson', 'pending', 5, 1.8, [leg('f', 'Hf', 1.8, undefined, { matchDate: day(5) })]),
  ];
  const list = derbies(tickets, { now: NOW, relations: { favorites: { unhinged: -6 }, unhinged: { favorites: -5 } } });
  assert.equal(list.length, 2, 'match f has only one camp');
  assert.equal(list[0].matchId, 'd', 'upcoming first');
  assert.equal(list[0].label, 'Bad blood');
  assert.ok(list[0].pre.text.length > 5);
  const e = list.find(x => x.matchId === 'e');
  assert.equal(e.winner, 'h2h:Draw');
  assert.equal(e.after[0].who, 'skeptic');
});

test('awards: champion, spoon and long shot from the test season only', () => {
  const tickets = [ticket('favorites', 'won', 20, 2), ticket('favorites', 'won', 10, 1.5), ticket('unhinged', 'won', 2, 12), ticket('slips', 'lost', 60, 2.5),
    ticket('slips', 'won', 500, 3, undefined, { season: 2 })];
  const awards = computeAwards({ tickets, seasons: { slips: 1 }, keys: ['favorites', 'unhinged', 'slips'] });
  const by = id => awards.find(a => a.id === id);
  assert.deepEqual(by('champion').nominees[0].keys, ['favorites'], 'favorites +25 beats unhinged +22');
  assert.deepEqual(by('spoon').nominees[0].keys, ['slips'], 'the 500 RON win was in another season');
  assert.deepEqual(by('longshot').nominees[0].keys, ['unhinged']);
  assert.ok(by('champion').speech.text && by('champion').heckle?.text);
});

test('awards night film: due once, every envelope opened, unseated AIs speak through the Chair', async () => {
  const { buildAwardsFilm } = await import('../film/awards.js');
  const { filmDue } = await import('../film/script.js');
  const tickets = [ticket('favorites', 'won', 20, 2), ticket('rationmeal', 'won', 30, 2), ticket('slips', 'lost', 60, 2.5)];
  const list = computeAwards({ tickets, keys: ['favorites', 'rationmeal', 'slips'] });
  const awards = { at: new Date(NOW).toISOString(), by: 'rules', list };
  assert.deepEqual(filmDue({ awards }, []), { week: 'awards', cut: 'final' });
  assert.equal(filmDue({ awards }, [{ week: 'awards' }]), null, 'only once');
  const film = buildAwardsFilm(awards, { favorites: 'Favorites', rationmeal: 'RATIONMEAL', slips: '60 / 10 slips' });
  assert.equal(film.beats.filter(b => b.type === 'pick').length, list.length);
  assert.ok(film.beats.some(b => b.type === 'line' && b.who === 'chair' && b.text.startsWith('RATIONMEAL could not be here')), 'RATIONMEAL has no seat');
  assert.ok(!film.beats.some(b => b.type === 'line' && b.who === 'rationmeal'));
});
