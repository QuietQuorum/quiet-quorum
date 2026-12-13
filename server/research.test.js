import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AIS, RESEARCHERS } from '../src/services/aiCatalog.js';
import { statusOf } from '../src/services/chatView.js';
import { chatState, chatTick, ownerAction } from './chatroom.js';
import { EXPERIMENTS, ratesFrom, readSeason, verdict } from './experiments.js';
import { RESEARCH, SOURCES, nextExperiment, researchPublic, researchTick } from './research.js';
import { RARE, rarePrices, rarePublic, rareResults, rareTick } from './rare.js';

const HOUR = 3600000, DAY = 24 * HOUR, MINUTE = 60000, iso = ms => new Date(ms).toISOString();
const EVENING = Date.parse('2026-12-14T18:05:00Z');
const world = () => ({ ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), tickets: [] });
const plain = live => live.filter(m => !m.event);
async function night(s, from, dir) {
  let found = null, t = from, passes = 0;
  do { found = await researchTick(s, chatState(s), { now: t, dir }); t += 15 * MINUTE; passes++; } while (!found && passes < 20);
  return { found, passes, end: t };
}

test('a night of research: one season per pass, a true status, one message with its idea', async () => {
  const s = world(), social = chatState(s);
  assert.equal(await researchTick(s, social, { now: EVENING - 2 * HOUR }), null);
  assert.equal(s.research.job, null, 'not before the evening');
  await researchTick(s, social, { now: EVENING });
  const job = researchPublic(s).job;
  assert.equal(job.key, RESEARCHERS[0]);
  assert.equal(job.done, 1);
  assert.equal(job.season, '2013/14');
  assert.match(statusOf({ research: researchPublic(s) }, job.key).text, /season 2 of \d+/);
  assert.equal(JSON.stringify(researchPublic(s)).includes('acc'), false, 'the working numbers stay in the engine');
  await researchTick(s, social, { now: EVENING + MINUTE });
  assert.equal(s.research.job.done, 1, 'not faster than one season every ten minutes');
  const { found, end } = await night(s, EVENING + 15 * MINUTE);
  assert.equal(found.key, 'poisson');
  const [message, idea] = plain(social.live);
  assert.equal(message.room, 'you-poisson');
  assert.ok(message.text.includes(found.text) && message.lab.rows.length);
  assert.ok(idea.ask && !idea.ask.answer);
  assert.equal(await researchTick(s, social, { now: end }), null);
  assert.equal(s.research.job, null, 'one experiment a night');
  assert.equal(nextExperiment(s, end + DAY).key, 'elo', 'the next AI tomorrow');
});

test('the owner answers an idea once: it goes on the list and nothing else changes', async () => {
  const s = world(), social = chatState(s);
  const { end } = await night(s, EVENING), before = JSON.stringify(s.ais), idea = plain(social.live).find(m => m.ask);
  assert.throws(() => ownerAction(s, { type: 'decide', message: idea.id, option: 'maybe' }, end), /gone/);
  ownerAction(s, { type: 'decide', message: idea.id, option: 'yes', at: end }, end);
  assert.equal(s.research.ideas[0].answer, 'yes');
  assert.match(social.live.at(-1).text, /stay exactly as they are/);
  assert.throws(() => ownerAction(s, { type: 'decide', message: idea.id, option: 'no' }, end), /already answered/);
  assert.equal(JSON.stringify(s.ais), before);
  ownerAction(s, { id: 'q', type: 'message', room: 'you-poisson', text: 'What are you studying?', at: end }, end);
  await chatTick(s, { now: end });
  assert.match(plain(social.live).at(-1).text, /My last one/);
});

test('weeks of research: everyone at most once a week, no question twice, every idea only once', async () => {
  const s = world(), said = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seasons-'));
  for (const f of ['1819', '2223', '2425']) fs.copyFileSync('public/sim/' + f + '.json', path.join(dir, f + '.json'));   // three seasons are enough here
  for (let d = 0; d < 35; d++) { const { found } = await night(s, EVENING + d * DAY, dir); if (found) said.push([d, found]); }
  for (const key of RESEARCHERS) {
    const days = said.filter(([, f]) => f.key === key).map(([d]) => d);
    assert.ok(days.length >= 3, key);
    days.slice(1).forEach((d, i) => assert.ok(d - days[i] >= 6, key + ' wrote twice in a week'));
  }
  fs.rmSync(dir, { recursive: true });
  assert.equal(new Set(said.map(([, f]) => f.title)).size, said.length);
  assert.equal(new Set(s.research.ideas.map(i => i.id)).size, s.research.ideas.length);
  for (const [, f] of said) assert.doesNotMatch(f.text + JSON.stringify(f.rows), /NaN|undefined|null|Infinity/);
  for (const x of SOURCES) assert.ok(x.for.every(k => RESEARCHERS.includes(k)));
  assert.ok(EXPERIMENTS.every(e => RESEARCHERS.includes(e.key)));
});

test('a season file is read without looking ahead, and the goal rates fit their prices', () => {
  const row = (t, h, a, hg, ag) => ['E0', t, h, a, hg, ag, 2, 3.5, 4, 1.9, 1.9, 0.5, 1.9, 1.9, ...Array(20).fill(2)];
  const games = readSeason({ rows: [row(0, 'A', 'B', 3, 0), row(4320, 'B', 'A', 1, 1)] });
  assert.equal(games[0].before[0].played, 0);
  assert.deepEqual(games[1].before[1].last.map(g => [g.gf, g.ga]), [[3, 0]], 'only games already played');
  assert.equal(games[1].before[0].rest, 3);
  const [h, a] = ratesFrom(0.55, [0.5, 0.25, 0.25]);
  assert.ok(h > a && h + a > 2.4 && h + a < 3.1);
});

test('what counts as clear: far outside luck, and in both halves', () => {
  const part = (won, n = 1000) => ({ n, won, exp: n / 2, v: n / 4 }), g = (a, b) => ({ all: part(a + b, 2000), halves: [part(a), part(b)] });
  assert.equal(verdict(g(560, 560)), 'clear');
  assert.equal(verdict(g(510, 510)), 'nothing');
  assert.equal(verdict(g(660, 500)), 'nothing', 'only the old seasons');
});

/* ------------------------------------------------------- rare prices --- */

const NOON = Date.parse('2026-12-14T12:00:00Z');
const book = (title, prices, at) => ({ title, last_update: iso(at), extra: true, markets: [{ key: 'h2h', last_update: iso(at), outcomes: ['Home FC', 'Draw', 'Away FC'].map((name, i) => ({ name, price: prices[i] })) }] });
/** Fair home chance about 48%; one bookmaker offers `home` for it. */
const match = (at, home = 2.25, extra = {}) => ({ id: 'm1', home_team: 'Home FC', away_team: 'Away FC', sport_title: 'English Premier League', commence_time: iso(NOON + DAY), statusName: 'STATUS_SCHEDULED',
  bookmakers: [book('Pinnacle', [2.02, 3.6, 3.9], at), ...['A', 'B', 'C', 'D'].map(t => book(t, [2.0, 3.5, 3.8], at)), book('Generous', [home, 3.4, 3.6], at)], ...extra });

test('a rare price needs two different downloads, daylight and time before kick-off', () => {
  const s = world(), social = chatState(s);
  assert.equal(rarePrices([match(NOON)], NOON).length, 1);
  assert.equal(rarePrices([match(NOON, 2.1)], NOON).length, 0, 'not enough above fair');
  assert.equal(rarePrices([match(NOON, 2.6)], NOON).length, 0, 'too good: a mistake');
  assert.equal(rarePrices([match(NOON, 2.25, { commence_time: iso(NOON + HOUR) })], NOON).length, 0, 'too close to kick-off');
  assert.equal(rareTick(s, social, [match(NOON)], NOON), null, 'seen once');
  assert.equal(rareTick(s, social, [match(NOON)], NOON + 15 * MINUTE), null, 'the same stored prices prove nothing');
  assert.equal(rarePublic(s).checking.length, 1);
  const later = NOON + 3 * HOUR;
  assert.equal(rareTick(s, social, [match(later, 2.05)], later), null);
  assert.equal(rarePublic(s).checking.length, 0, 'gone, forgotten');
  rareTick(s, social, [match(later)], later);
  const alert = rareTick(s, social, [match(later + 3 * HOUR)], later + 3 * HOUR);
  assert.ok(alert);
  const m = plain(social.live).at(-1);
  assert.equal(m.room, 'you-' + alert.key);
  assert.match(m.text, /Home FC to win at 2\.25 with Generous/);
  assert.match(m.text, /rare does not mean safe/);
  assert.equal(s.tickets.length, 0, 'nothing is bet');
});

test('never at night, one a day, and the same match only once', () => {
  const s = world(), social = chatState(s), night = Date.parse('2026-12-14T23:00:00Z');   // 01:00 in Bucharest
  const far = (at, id) => match(at, 2.25, { id, commence_time: iso(NOON + 3 * DAY) });
  rareTick(s, social, [far(night - 3 * HOUR, 'a')], night - 3 * HOUR);
  assert.equal(rareTick(s, social, [far(night, 'a')], night), null);
  const morning = Date.parse('2026-12-15T07:00:00Z');
  assert.ok(rareTick(s, social, [far(morning, 'a'), far(morning, 'b')], morning));
  assert.equal(rareTick(s, social, [far(morning + 3 * HOUR, 'a'), far(morning + 3 * HOUR, 'b')], morning + 3 * HOUR), null, 'one a day');
  const next = morning + DAY;
  assert.equal(rareTick(s, social, [far(next, 'a'), far(next, 'b')], next).matchId, 'b');
});

test('alerts are followed to the result with a running score', async () => {
  const s = world(), social = chatState(s);
  rareTick(s, social, [match(NOON)], NOON);
  const alert = rareTick(s, social, [match(NOON + 3 * HOUR)], NOON + 3 * HOUR), end = Date.parse(alert.kickoff) + 3 * HOUR;
  rareTick(s, social, [match(NOON + 20 * HOUR)], NOON + 20 * HOUR);
  assert.equal(await rareResults(s, social, async () => ({}), end), 0);
  assert.equal(await rareResults(s, social, async () => ({ m1: { homeScore: 2, awayScore: 1 } }), end), 1);
  assert.equal(social.live.find(m => m.id === alert.id).tip.result, 'won');
  assert.match(social.live.at(-1).text, /finished 2–1\. It came in\..*1 of 1 right, \+12\.50 RON/);
  assert.equal(rarePublic(s).score.profit, 12.5);
  assert.equal(await rareResults(s, social, async () => { throw new Error('not asked again'); }, end), 0);
  assert.equal(RARE.stake, 10);
  assert.ok(RESEARCH.rest < 7 * DAY);
});
