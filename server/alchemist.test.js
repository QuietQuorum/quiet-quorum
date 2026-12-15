import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BORROWED, EXAM, PRACTICE, describe, dice, examine, invent, measure, overlap, passMark, priceFor, randomIdea, readMatches, replay, sign, twist } from './alchemy.js';
import { alchemistTick, alchemyPublic, alchemyState, liveRecord, playing } from './alchemist.js';
import { alchemist, seasonGames } from './ai/alchemist.js';
import { chatState, membersOf, ownerAction, chatPublic } from './chatroom.js';
import { AIS } from '../src/services/aiCatalog.js';

const DAY = 86400000, MINUTE = 60000;
const sim = s => JSON.parse(fs.readFileSync(new URL('../public/sim/' + s + '.json', import.meta.url), 'utf8'));
const season = readMatches(sim('1819'));

test('the practice and exam seasons never overlap, and a match knows only what came before it', () => {
  assert.ok(EXAM.every(s => !PRACTICE.includes(s)) && Math.max(...PRACTICE.map(Number)) < Math.min(...EXAM.map(Number)));
  const file = sim('1819'), cut = 1500, changed = { ...file, rows: file.rows.map((r, i) => i < cut ? r : [...r.slice(0, 4), 9, 0, ...r.slice(6)]) }, other = readMatches(changed);
  for (let i = 0; i < cut; i++) assert.deepEqual(other[i].form, season[i].form);
  assert.equal(season[0].form[0], null);
});

test('ideas are always usable, twists differ, and every idea can be said in a sentence', () => {
  const rnd = dice('x');
  for (let i = 0; i < 400; i++) {
    const a = randomIdea(rnd), b = twist(a, rnd);
    for (const idea of [a, b]) {
      assert.ok(idea.lo < idea.hi && idea.leagues.length && !/undefined|NaN/.test(describe(idea)), describe(idea));
      if (idea.book === 'best' || idea.ask.some(c => c.k === 'edge')) assert.ok(idea.leagues.every(l => ['E0', 'SP1'].includes(l)), 'only where sharp prices exist live');
    }
    assert.notEqual(sign(a), sign(b));
  }
});

test('the exam lets luck through less than once in a hundred, and the mark rises', () => {
  const rnd = dice('luck'); let passed = 0;
  for (let k = 0; k < 4000; k++) {
    // Bets that break even exactly, with a closing price that (kindly) always agrees.
    const bets = Array.from({ length: 300 }, (_, i) => { const price = 1.5 + rnd() * 2; return { at: i, season: EXAM[i % 4], price, won: rnd() < 1 / price, close: 1 / price + 0.01 }; });
    if (examine(bets, 1).passed) passed++;
  }
  assert.ok(passed / 4000 < 0.013, 'passed ' + passed);
  assert.equal(passMark(1), 0.01); assert.equal(passMark(5), 0.01); assert.ok(passMark(20) < 0.003);
});

test('a real advantage passes, and each check can fail it on its own', () => {
  const make = (n, change = () => ({})) => Array.from({ length: n }, (_, i) => ({ at: i, season: EXAM[i % 4], price: 2.1, won: i % 8 < 5, close: 0.55, ...change(i) }));
  assert.ok(examine(make(400), 1).passed);
  const failed = (bets, id, number = 1) => { const e = examine(bets, number); assert.ok(!e.passed && !e.checks.find(c => c.id === id).ok, id); };
  failed(make(90), 'n'); failed(make(400, () => ({ close: 0.4 })), 'close'); failed(make(400, i => ({ won: i % 2 === 0 })), 'luck');
  failed(make(400, i => ({ season: i < 300 ? EXAM[0] : EXAM[1] })), 'seasons');
  assert.equal(examine([], 1).passed, false);
});

test('inventing keeps the best of every kind and never brings back an examined idea or its twin', () => {
  const shelf = {}, rnd = dice('y');
  assert.equal(invent(shelf, season, rnd, { tries: 400, borrowed: BORROWED }), 400);
  const top = shelf['one:home'][0], bets = replay(top.idea, season), again = {};
  invent(again, season, dice('y'), { tries: 400, borrowed: BORROWED, examined: [top.idea] });
  for (const s of Object.values(again).flat()) { assert.notEqual(s.sign, top.sign); assert.ok(overlap(bets, replay(s.idea, season), top.idea.bet, s.idea.bet) <= 0.5); }
  const m = measure(bets); assert.equal(m.n, top.n); assert.ok(Math.abs(m.z - top.z) < 0.01);
});

/** Small made-up seasons in which home wins at 2.00-2.40 always pay too much when `gift` is on in that season. */
function folder(gift) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-'));
  for (const s of [...PRACTICE, ...EXAM]) {
    const rnd = dice(s), start = Date.UTC(2000 + Number(s.slice(0, 2)), 7, 10) / MINUTE, rows = [];
    for (let i = 0; i < 400; i++) {
      const p = gift(s) ? 0.62 : 0.42, u = rnd(), score = u < p ? [2, 0] : u < p + 0.2 ? [1, 1] : [0, 1];
      const close = gift(s) ? [1.6, 4.2, 6] : [2.3, 3.4, 3.2];
      rows.push(['D1', start + i * 900, 'T' + i % 20, 'T' + (i * 7 + 3) % 20, ...score, 2.2, 3.3, 3.2, 0, 0, 0, 0, 0, 2.25, 3.4, 3.3, 1.95, 1.95, 0, 0, ...close, 1.95, 1.95, 0, 0, 2.3, 3.4, 3.4, 2.2, 3.3, 3.2]);
    }
    fs.writeFileSync(path.join(dir, s + '.json'), JSON.stringify({ season: s, rows }));
  }
  return dir;
}
const world = () => ({ ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), tickets: [] });
/** Engine passes every 15 minutes until an exam is held. */
function run(s, dir, from = Date.parse('2026-12-14T18:00:00Z'), passes = 500) {
  for (let i = 0; i < passes; i++) { const now = from + i * 15 * MINUTE, out = alchemistTick(s, chatState(s), { now, dir }); if (out.exam) return { now, ...out }; }
  return null;
}

test('a gift that lasts passes: it is defended, announced and then bet; a gift that ended fails', () => {
  const s = world(), dir = folder(() => true), out = run(s, dir), social = chatState(s);
  assert.ok(out.exam.passed, JSON.stringify([out.exam.words, out.exam.practice.n, out.exam.result])); assert.equal(out.news.length, 1); assert.ok(!/odds|RON|\d/.test(out.news[0][1]), 'nothing specific on the phone');
  const room = social.live.filter(m => m.room === 'lab'); assert.ok(room.length >= 8); assert.ok(room.every(m => !/undefined|NaN/.test(m.text + JSON.stringify(m.lab || ''))));
  const ats = room.map(m => Date.parse(m.at)); assert.deepEqual(ats, [...ats].sort((a, b) => a - b));
  assert.ok(social.live.some(m => m.room === 'you-alchemist'));
  assert.ok(membersOf(s, 'lab').includes('skeptic')); ownerAction(s, { id: 'abcdef12', type: 'message', room: 'lab', text: 'Why?' });
  assert.equal(chatPublic(s).rooms.find(r => r.id === 'lab').icon, 'lab');
  assert.equal(playing(s).length, 1);
  const book = alchemyPublic(s); assert.ok(book.notebook.length > 0 && book.notebook.length <= 40); assert.ok(book.notebook.every(e => e.words && ['few', 'twin', 'lost', 'luck', 'ready'].includes(e.verdict)));
  assert.equal(Object.values(book.counts).reduce((x, y) => x + y, 0) <= s.alchemy.tried, true);
  assert.equal(alchemistTick(s, social, { now: out.now + 15 * MINUTE, dir }).exam, null, 'one exam at a time');

  const t = world(), old = folder(x => PRACTICE.includes(x)), fail = run(t, old);
  assert.equal(fail.exam.passed, false); assert.equal(fail.news.length, 0); assert.equal(playing(t).length, 0); assert.ok(fail.exam.practice.roi > 0.2);
  const shown = JSON.stringify(alchemyPublic(t)); assert.ok(!shown.includes('"ask"')); assert.ok(shown.includes('Back '));
  assert.equal(alchemyPublic(t).exams.length, 1);
});

test('live: the same facts as in the old seasons, only its own strategies, small singles', () => {
  const now = Date.parse('2026-12-14T12:00:00Z'), date = d => now - d * DAY, results = [];
  for (let i = 1; i <= 6; i++) { results.push({ league: '720', date: date(i * 7), homeId: 'h', awayId: 'x' + i, homeScore: 2, awayScore: 0 }, { league: '2', date: date(i * 7 - 3), homeId: 'h', awayId: 'e' + i, homeScore: 0, awayScore: 4 }, { league: '720', date: date(i * 7), homeId: 'y' + i, awayId: 'a', homeScore: 1, awayScore: 0 }); }
  results.push({ league: '720', date: date(200), homeId: 'h', awayId: 'a', homeScore: 0, awayScore: 5 });
  const games = seasonGames(results, now); assert.equal(games.get('h').length, 6, 'league games of this season only');
  const match = { id: 'm', league: '720', sport_title: 'Bundesliga', homeId: 'h', awayId: 'a', home_team: 'H', away_team: 'A', commence_time: new Date(now + DAY).toISOString(), statusName: 'STATUS_SCHEDULED',
    bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [{ name: 'H', price: 1.9 }, { name: 'Draw', price: 3.5 }, { name: 'A', price: 4.2 }] }] }] };
  const idea = { bet: 0, book: 'one', leagues: ['D1'], lo: 1.6, hi: 2, part: null, ask: [{ k: 'selfForm', min: true, v: 2.4 }, { k: 'oppForm', min: false, v: 0.6 }, { k: 'selfRest', min: true, v: 7.5 }] };
  const strategies = [{ id: 'exam-1', exam: 1, idea, words: 'x', roi: 0.1 }], wallet = { deposit: 20000, tickets: [] }, models = { lab: games };
  const [t] = alchemist(wallet, [match], { now, models, strategies });
  assert.equal(t.idea, 'exam-1'); assert.equal(t.selections.length, 1); assert.equal(t.stake, 4); assert.equal(t.selections[0].selection, 'H');
  assert.equal(alchemist(wallet, [match], { now, models }).length, 0, 'no strategy, no bets');
  assert.equal(alchemist(wallet, [{ ...match, league: '2' }], { now, models, strategies }).length, 0);
});

test('a strategy that loses on real weekends is dropped, one that wins is reported once', () => {
  const dir = os.tmpdir(), noon = Date.parse('2026-12-16T12:00:00Z');
  const trial = (won, closing) => { const s = world(), a = alchemyState(s); a.strategies.push({ id: 'exam-1', exam: 1, idea: BORROWED[0], words: 'Back x.', status: 'playing' });
    s.tickets = Array.from({ length: 50 }, (_, i) => ({ source: 'ai', strategy: 'alchemist', idea: 'exam-1', status: won(i) ? 'won' : 'lost', stake: 4, potentialReturn: 8, selections: [{ price: 2, closingPrice: closing }] }));
    return { s, news: alchemistTick(s, chatState(s), { now: noon, dir }).news }; };
  const bad = trial(i => i % 3 === 0, 2.1); assert.equal(playing(bad.s).length, 0); assert.equal(bad.news.length, 1);
  const unlucky = trial(i => i % 3 === 0, 1.9); assert.equal(playing(unlucky.s).length, 1, 'good prices: it gets 60 bets');
  const good = trial(i => i % 3 !== 0, 1.9); assert.equal(good.news.length, 1); assert.equal(alchemistTick(good.s, chatState(good.s), { now: noon + DAY, dir }).news.length, 0);
  assert.equal(liveRecord(good.s.tickets, 'exam-1').n, 50);
});

test('an idea asks nothing that is unknown before kick-off', () => {
  const m = { league: 'D1', month: 9, form: [null, null], one: [1.5, 4, 6, 1.9, 1.9], best: [0, 0, 0, 0, 0], sharp: [0, 0, 0, 0, 0] };
  const idea = { bet: 0, book: 'one', leagues: ['D1'], lo: 1.4, hi: 1.6, part: null, ask: [] };
  assert.equal(priceFor(idea, m), 1.5);
  for (const k of ['selfForm', 'oppForm', 'selfRest', 'edge']) for (const min of [true, false]) assert.equal(priceFor({ ...idea, ask: [{ k, min, v: 1 }] }, m), 0, k);
});
