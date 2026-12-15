// The Alchemist (owner, 14 Dec 2026): looks for strategies on old seasons at night, defends its best one before the others,
// and sits a strict exam on seasons it has never seen. Only what passes is bet, from its own practice wallet.
// The rules of the search and the exam are in alchemy.js; this file keeps the diary, the chat room and the follow-up.
// - 40 ideas an engine pass, at night (18-04 UTC). One exam a week at most (Sunday evening); the very first after FIRST ideas.
// - The exam seasons are opened here only, in hold(), for one idea that has been chosen already.
// - Every exam is kept for good: they set the pass mark, and nothing like an examined idea may come back.
import fs from 'node:fs';
import path from 'node:path';
import { AIS } from '../src/services/aiCatalog.js';
import { BORROWED, EXAM, PRACTICE, RULES, candidate, closest, describe, dice, drawerOf, examine, invent, measure, overlap, passMark, readMatches, replay } from './alchemy.js';
import { config } from './config.js';
import { log } from './log.js';

const DAY = 86400000, MINUTE = 60000;
export const LAB_ROOM = 'lab', ME = 'alchemist';
export const NOTEBOOK = 40;   // the last ideas it keeps in words, for its profile
export const LAB = { tries: 40, from: 18, until: 4, gap: 10 * MINUTE, first: 800, examHour: 17, perWeek: 500, playing: 2, look: 30, judge: 60, good: 50 };
const simDir = () => path.join(config.root, 'public', 'sim');
const load = (dir, seasons) => seasons.flatMap(s => readMatches(JSON.parse(fs.readFileSync(path.join(dir, s + '.json'), 'utf8'))));
const seasonName = s => '20' + s.slice(0, 2) + '/' + s.slice(2);
const num = n => Math.round(n).toLocaleString('en-US');
const pct = (v, d = 1) => (v * 100).toFixed(d) + '%', signed = (v, d = 1) => (v > 0 ? '+' : '') + pct(v, d);
const units = v => (v > 0 ? '+' : '') + v.toFixed(0);
const oneIn = p => p < 1e-5 ? '1 in 100,000' : '1 in ' + num(1 / p);
const weekOf = now => Math.floor((now - 4 * DAY) / (7 * DAY));   // weeks run Monday to Sunday (UTC)
const list = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1);

export function alchemyState(state) {
  return state.alchemy ||= { shelf: {}, exams: [], strategies: [], tried: 0, week: null, weekTried: 0, at: 0, rounds: 0, examWeek: null };
}
/** The strategies it may bet now. */
export const playing = state => (state.alchemy?.strategies || []).filter(s => s.status === 'playing');

/** The room where ideas are defended. The owner can write there. */
export function labRoom(state) {
  return { id: LAB_ROOM, title: 'The exam room', icon: 'lab', note: 'The Alchemist defends its best idea here before every exam, the others look for the hole in it. You can join in.',
    empty: 'No exam yet. The Alchemist is still trying ideas at night.', members: [ME, 'skeptic', 'poisson', 'elo', 'sharpSingles', 'rationmeal'].filter(k => AIS[k] && state.ais[k]) };
}

/* ---------------------------------------------------- the defence --- */

/** What the others say, each from one real number of the practice seasons, and whether they expect a pass. */
export function defence(m, tried, idea) {
  const lost = m.seasons.filter(s => s.profit < 0), wonders = tried * m.luck;
  return [
    { who: 'poisson', pass: wonders < 0.5, text: 'A run like that happens by luck ' + oneIn(m.luck) + ' times. You have tried ' + num(tried) + ' ideas. So luck alone should have handed you about ' + (wonders < 1 ? wonders.toFixed(1) : num(wonders)) + ' of these by now.' },
    { who: 'sharpSingles', pass: m.close > 0, text: m.close === null ? 'There is no closing price for these. I cannot help you.' : m.close > 0 ? 'You paid ' + pct(m.close) + ' less than the closing price said was fair. That is the first thing here I like.'
      : 'By kick-off the market said these bets were worth ' + signed(m.close) + ' each. You won anyway. That is not a skill, that is a good mood.' },
    { who: 'elo', pass: lost.length <= 1, text: lost.length ? 'It lost money in ' + list(lost.map(s => seasonName(s.season)).slice(0, 4)) + (lost.length > 4 ? ' and ' + (lost.length - 4) + ' more' : '') + '. ' + (lost.length <= 2 ? 'I have seen worse.' : 'Which of those years were you planning to skip?') : 'A profit in every practice season. Either you are good or you looked very hard.' },
    ...(idea.book === 'best' ? [{ who: 'rationmeal', pass: true, text: 'It needs the best price of many bookmakers every time. A normal punter has one account, so even if it passes, it is not for everybody.' }]
      : [{ who: 'rationmeal', pass: m.odds <= 2.2, text: 'Average odds ' + m.odds.toFixed(2) + ', ' + pct(m.won / m.n, 0) + ' of them won. ' + (m.odds <= 2.2 ? 'I could live with that rhythm.' : 'That means long losing runs. I would not sleep.') }]),
    { who: 'skeptic', pass: false, text: 'Take away your 5 best wins of ' + num(m.n) + ' bets and ' + units(m.profit) + ' units become ' + units(m.withoutBest) + '. And you chose it because it looked good. The exam has not seen it yet. I say it fails.' },
  ];
}

const FAIL = { n: e => 'only ' + e.n + ' bets in four seasons, and ' + RULES.n + ' are needed', luck: e => 'the result could be luck (' + (e.profit > 0 ? oneIn(e.luck) : 'it did not even make a profit') + ', the mark was ' + oneIn(e.mark) + ')',
  seasons: e => 'a profit in only ' + e.plus + ' of 4 seasons', best: () => 'nothing left without its 5 best wins', close: () => 'the closing price did not agree with it' };
const rowsOf = m => [['Bets', num(m.n) + ', ' + num(m.won) + ' won'], ['Return', signed(m.roi)], ['Average odds', m.odds.toFixed(2)], ['Chance of doing this by luck', m.profit > 0 ? oneIn(m.luck) : 'no profit to explain'],
  ['Seasons in profit', m.seasons.filter(s => s.profit > 0).length + ' of ' + m.seasons.length], ['Without its 5 best wins', units(m.withoutBest) + ' units'], ['Against the closing price', m.close === null ? 'unknown' : signed(m.close)]];
const slim = m => ({ n: m.n, won: m.won, profit: Math.round(m.profit * 10) / 10, roi: m.roi, luck: m.luck, odds: m.odds, withoutBest: Math.round(m.withoutBest * 10) / 10, close: m.close, seasons: m.seasons.map(s => ({ ...s, profit: Math.round(s.profit * 10) / 10 })) });

/** The defence and the exam of one idea. The only place where the exam seasons are read. */
function hold(a, social, chosen, practice, dir, now) {
  const idea = chosen.idea, words = describe(idea), m = measure(replay(idea, practice)), number = a.exams.length + 1;
  const talk = defence(m, a.tried, idea).filter(l => AIS[l.who]);
  const e = examine(replay(idea, load(dir, EXAM)), number), id = 'exam-' + number, failed = e.checks.filter(c => !c.ok);
  const exam = { id, number, at: new Date(now).toISOString(), idea, words, tried: a.tried, from: idea.from || null, practice: slim(m), result: { ...slim(e), mark: e.mark, plus: e.plus, checks: e.checks }, passed: e.passed,
    guesses: Object.fromEntries(talk.map(l => [l.who, l.pass])) };
  a.exams.unshift(exam);
  // Nothing close to it stays on the shelf.
  const bets = replay(idea, practice);
  for (const d of Object.keys(a.shelf)) { a.shelf[d] = a.shelf[d].filter(s => s.sign !== chosen.sign && overlap(bets, replay(s.idea, practice), idea.bet, s.idea.bet) <= 0.5); if (!a.shelf[d].length) delete a.shelf[d]; }

  const right = talk.filter(l => l.pass === e.passed).map(l => AIS[l.who].name), why = list(failed.map(c => FAIL[c.id](e)));
  const lines = [
    { who: ME, text: 'Exam ' + number + '. I have tried ' + num(a.tried) + ' ideas and this is the one I will defend' + (idea.from && AIS[idea.from] ? ', borrowed from ' + AIS[idea.from].name : '') + '. ' + words + ' In ten old seasons it returned ' + signed(m.roi) + ' over ' + num(m.n) + ' bets.', lab: { title: 'Practice, the seasons it was built on.', rows: rowsOf(m), seasons: seasonName(PRACTICE[0]) + ' to ' + seasonName(PRACTICE.at(-1)) } },
    ...talk.map(({ who, text }) => ({ who, text })),
    { who: ME, text: 'Enough. Open the four seasons I have never seen.' },
    { who: ME, text: e.passed ? 'PASSED. ' + signed(e.roi) + ' over ' + num(e.n) + ' bets on seasons I had never seen, all five checks. I will play it with my own practice wallet, 2% a bet, and we will see if it survives real weekends.'
      : 'Failed. ' + (e.n ? signed(e.roi) + ' over ' + num(e.n) + ' bets. ' : '') + why[0].toUpperCase() + why.slice(1) + '. I will not bring it back, and nothing that looks like it.', lab: { title: 'The exam, pass mark ' + oneIn(e.mark) + '.', rows: rowsOf(e), seasons: seasonName(EXAM[0]) + ' to ' + seasonName(EXAM.at(-1)) } },
    { who: 'skeptic', text: e.passed ? 'I was wrong about the exam. I have not been wrong about the weekends yet. Small stakes.' : right.length > 1 ? 'For the record, ' + list(right) + ' called it.' : 'As I said.' },
  ].filter(l => AIS[l.who]);
  lines.forEach((l, i) => social.live.push({ id: 'lab:' + id + ':' + i, room: LAB_ROOM, at: new Date(now - (lines.length - 1 - i) * 45000).toISOString(), by: 'rules', ...l }));

  if (!e.passed) return { exam, news: [] };
  a.strategies.unshift({ id, exam: number, idea, words, roi: e.roi, since: exam.at, status: 'playing' });
  playing({ alchemy: a }).slice(LAB.playing).forEach(s => Object.assign(s, { status: 'rested', until: exam.at, why: 'Made room for a newer one.' }));
  const only = idea.book === 'best' ? ' It needs the best price of many bookmakers, so with one account alone it does not work.' : '';
  social.live.push({ id: 'lab:' + id + ':you', room: 'you-' + ME, who: ME, at: new Date(now + 1000).toISOString(), by: 'rules',
    text: 'One of my ideas passed. ' + words + ' On four seasons it had never seen: ' + signed(e.roi) + ' over ' + num(e.n) + ' bets, and the chance of that by luck is ' + oneIn(e.luck) + '.' + only + ' Past seasons are not a promise, so I play it with practice money first. I will write again after ' + LAB.good + ' live bets, or when I drop it.',
    lab: { title: 'Exam ' + number + '.', rows: rowsOf(e), seasons: seasonName(EXAM[0]) + ' to ' + seasonName(EXAM.at(-1)) } });
  return { exam, news: [['The Alchemist passed an exam', 'One of its strategies held up on seasons it had never seen. Tap to read it (it can take a few minutes to appear).', '/fun?room=you-' + ME]] };
}

/* ----------------------------------------------------- real weekends --- */

/** How a strategy does on live matches: { n, won, profit, staked, beat } (beat = average price against the closing price). */
export function liveRecord(tickets, id) {
  const done = tickets.filter(t => t.strategy === ME && t.idea === id && ['won', 'lost'].includes(t.status)), priced = done.map(t => t.selections[0]).filter(l => l.closingPrice > 1);
  return { n: done.length, won: done.filter(t => t.status === 'won').length, staked: done.reduce((s, t) => s + t.stake, 0), profit: Math.round(done.reduce((s, t) => s + (t.status === 'won' ? t.potentialReturn - t.stake : -t.stake), 0) * 100) / 100,
    beat: priced.length ? priced.reduce((s, l) => s + l.price / l.closingPrice - 1, 0) / priced.length : null, open: tickets.filter(t => t.strategy === ME && t.idea === id && t.status === 'pending').length };
}

/** Drops what does not survive live: losing with bad prices after 30 bets, or losing at all after 60. */
function follow(state, a, social, now) {
  const news = [];
  for (const s of playing(state)) {
    const r = liveRecord(state.tickets, s.id), say = (id, text) => [LAB_ROOM, 'you-' + ME].forEach((room, i) => social.live.push({ id: 'lab:' + s.id + ':' + id + ':' + i, room, who: ME, at: new Date(now + i * 1000).toISOString(), by: 'rules', text }));
    const facts = r.n + ' live bets, ' + r.won + ' won, ' + (r.profit > 0 ? '+' : '') + r.profit.toFixed(2) + ' RON';
    if (r.profit < 0 && (r.n >= LAB.judge || (r.n >= LAB.look && r.beat !== null && r.beat < 0))) {
      Object.assign(s, { status: 'dropped', until: new Date(now).toISOString(), why: facts + '.' });
      say('drop', 'I am dropping the strategy from exam ' + s.exam + '. ' + facts + (r.beat !== null && r.beat < 0 ? ', and the prices I took were worse than the closing ones' : '') + '. It passed the exam and failed the weekends. That is what the weekends are for.');
      news.push(['The Alchemist dropped a strategy', 'It did not survive live matches. Tap to read why.', '/fun?room=you-' + ME]);
    } else if (!s.reported && r.n >= LAB.good && r.profit > 0) {
      s.reported = true;
      say('good', 'The strategy from exam ' + s.exam + ' is still alive: ' + facts + '. ' + s.words + ' Fifty bets is a start, not proof.');
      news.push(['The Alchemist has live results', 'A strategy is still in profit after ' + LAB.good + ' live bets. Tap to read it.', '/fun?room=you-' + ME]);
    }
  }
  return news;
}

/** Every engine pass. Returns { tried, exam, news } (news: phone messages, no details: ntfy is not encrypted). */
export function alchemistTick(state, social, { now = Date.now(), dir = simDir() } = {}) {
  const a = alchemyState(state), d = new Date(now), hour = d.getUTCHours(), week = weekOf(now), out = { tried: 0, exam: null, news: follow(state, a, social, now) };
  if (!state.ais[ME] || state.ais[ME].enabled === false) return out;
  if (a.week !== week) { a.week = week; a.weekTried = 0; }
  const night = hour >= LAB.from || hour < LAB.until, sunday = d.getUTCDay() === 0 && hour >= LAB.examHour && a.examWeek !== week && a.exams.length > 0 && a.weekTried >= LAB.perWeek;
  const first = !a.exams.length && a.tried >= LAB.first && (a.firstTry || 0) + LAB.first <= a.tried;
  if (now - a.at < LAB.gap || !(night || sunday || first)) return out;
  a.at = now;
  const practice = load(dir, PRACTICE);
  if (night) {
    const at = new Date(now).toISOString(), page = [], counts = a.counts ||= {};
    const note = e => { counts[e.verdict] = (counts[e.verdict] || 0) + 1; page.push({ at, words: describe(e.idea), how: e.how === 'borrowed' && e.idea.from ? 'borrowed from ' + e.idea.from : e.how, n: e.n, roi: e.roi === null ? null : Math.round(e.roi * 1000) / 1000, verdict: e.verdict }); };
    out.tried = invent(a.shelf, practice, dice('round ' + ++a.rounds), { tries: LAB.tries, borrowed: a.rounds === 1 ? BORROWED : [], examined: a.exams.map(e => e.idea), note });
    a.notebook = [...page.reverse(), ...(a.notebook || [])].slice(0, NOTEBOOK);
    a.tried += out.tried; a.weekTried += out.tried;
  }
  if (!sunday && !first) return out;
  if (sunday) a.examWeek = week; else a.firstTry = a.tried;
  const chosen = candidate(a.shelf);
  if (!chosen) {
    const best = closest(a.shelf);
    social.live.push({ id: 'lab:none:' + week + ':' + a.tried, room: LAB_ROOM, who: ME, at: d.toISOString(), by: 'rules', text: num(a.tried) + ' ideas so far and none good enough even to sit an exam.' + (best ? ' The closest: ' + describe(best.idea) + ' It returned ' + signed(best.roi) + ' over ' + num(best.n) + ' bets in practice, and that is still too close to luck.' : '') });
    return out;
  }
  const done = hold(a, social, chosen, practice, dir, now);
  if (first && d.getUTCDay() === 0) a.examWeek = week;
  out.exam = done.exam; out.news.push(...done.news);
  log.info('Alchemist exam ' + done.exam.number + ': ' + (done.exam.passed ? 'passed' : 'failed'));
  return out;
}

/** What it can tell about its own work, for the chats. */
export function alchemyFacts(state) {
  const a = state.alchemy;
  if (!a) return null;
  const e = a.exams[0], passed = a.exams.filter(x => x.passed).length;
  return { studyingNow: null, ideasTried: a.tried, exams: a.exams.length, passed, lastFinding: { question: num(a.tried) + ' ideas tried, ' + a.exams.length + ' exams taken, ' + passed + ' passed.',
    answer: e ? 'The last exam: ' + e.words + ' ' + (e.passed ? 'It passed.' : 'It failed.') : 'The first exam is still to come.' } };
}

/** For the pages. */
export function alchemyPublic(state) {
  const a = state.alchemy;
  if (!a) return null;
  const best = Object.values(a.shelf).map(l => l[0]).filter(s => s?.roi > 0).sort((x, y) => y.z - x.z).slice(0, 3);
  return { notebook: a.notebook || [], counts: a.counts || {}, tried: a.tried, weekTried: a.week === weekOf(Date.now()) ? a.weekTried : 0, at: a.at || null, first: LAB.first, mark: passMark(a.exams.length + 1), examWeek: a.examWeek === weekOf(Date.now()), rules: RULES,
    shelf: best.map(s => ({ words: describe(s.idea), drawer: drawerOf(s.idea), n: s.n, roi: s.roi, ready: Boolean(s.ready) })), exams: a.exams.map(({ idea, ...e }) => e),
    strategies: a.strategies.map(({ idea, ...s }) => ({ ...s, live: liveRecord(state.tickets, s.id) })) };
}
