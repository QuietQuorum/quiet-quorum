// The AIs' night school (owner, 13 Dec 2026): the statistics AIs take turns, one experiment a night.
// - An experiment is real work (experiments.js): one past season is read per engine pass, so "reading 2018/19"
//   in the chats is exactly what is happening at that moment.
// - The finding is one private message to the owner, at most one a week per AI. Groq may add an opening line
//   without any number in it; the result itself is always written from the counted numbers.
// - A finding may come with an idea: a change, or a data source from a list checked by hand. The owner's yes only
//   puts it on a list. Nothing in this file changes how an AI bets.
import fs from 'node:fs';
import path from 'node:path';
import { AIS, RESEARCHERS } from '../src/services/aiCatalog.js';
import { config } from './config.js';
import { EXPERIMENTS, readSeason } from './experiments.js';
import { log } from './log.js';
import { clubWords, factCheck } from './truth.js';

const DAY = 86400000, MINUTE = 60000;
export const RESEARCH = { hour: 18, gap: 10 * MINUTE, rest: 6 * DAY, again: 90 * DAY, keep: 60 };
const seasonName = file => '20' + file.slice(0, 2) + '/' + file.slice(2, 4);
const simDir = () => path.join(config.root, 'public', 'sim');
const seasonFiles = dir => fs.readdirSync(dir).filter(f => /^\d{4}\.json$/.test(f)).sort();

// Checked by hand on 13 Dec 2026 (opened, or read on the owner's own page). Left out on purpose: Club Elo (its address did
// not answer) and expected goals (the good free source closed in January 2026; the rest would mean copying websites).
export const SOURCES = [
  { id: 'romania', for: ['elo', 'favorites', 'favSingles'], name: 'the Romanian league file from football-data.co.uk', text: 'It has the Romanian results since 2012 with the final prices, and it is free. Today my old seasons know nothing about your own league.' },
  { id: 'weather', for: ['poisson'], name: 'Open-Meteo, a weather archive', text: 'Rain and wind at every ground, also for old games, free for hobby projects. I want to know if storms eat goals.' },
  { id: 'injuries', for: ['skeptic', 'favorites'], name: 'API-Football, for injuries', text: 'The free plan allows 100 questions a day and needs an account. Somebody has to check first what it really includes.' },
  { id: 'odds', for: ['sharpSingles', 'price'], name: 'a bigger plan at The Odds API', text: 'It would show sharp prices in more leagues, more often. It also costs 30 dollars a month, and this is practice money, so I would understand a no.' },
  { id: 'shots', for: ['poisson', 'skeptic'], name: 'StatsBomb open data', text: 'Every shot of some past competitions, free as long as we name them. Old games only, so it is for learning, not for next weekend.' },
];

export function researchState(state) {
  return state.research ||= { job: null, runs: {}, findings: [], ideas: [], last: null, day: null };
}

/** Whose turn it is and with what: the next researcher in line that still has a fresh question. */
export function nextExperiment(state, now = Date.now()) {
  const r = researchState(state), from = RESEARCHERS.indexOf(r.last) + 1;
  for (let i = 0; i < RESEARCHERS.length; i++) {
    const key = RESEARCHERS[(from + i) % RESEARCHERS.length], said = r.findings.find(f => f.key === key);
    if (!state.ais[key] || state.ais[key].enabled === false || (said && Date.parse(said.at) > now - RESEARCH.rest)) continue;
    const next = EXPERIMENTS.filter(e => e.key === key && !(r.runs[e.id] > now - RESEARCH.again)).sort((a, b) => (r.runs[a.id] || 0) - (r.runs[b.id] || 0))[0];
    if (next) return next;
  }
  return null;
}

const EMOJI = /\p{Extended_Pictographic}|\u{FE0F}/gu;
const OPENER = { poisson: 'Boss, I was up late with the goals again.', elo: 'I put my own ratings on trial tonight.', sharpSingles: 'Quick note from the price desk.', favorites: 'I did some homework on my favourites.',
  skeptic: 'I did not believe something, so I checked it.', price: 'I went through the old price lists.', favSingles: 'One question, one answer. My style.' };

/** One opening line in character from Groq. Never a number and never the result, so it cannot get either wrong. */
async function opening(finding, usage, clubs) {
  if (!usage) return null;
  const { askJson } = await import('./groq.js');
  const out = await askJson('You write ONE opening line for a private message from a betting AI to its owner, just before it reports an experiment it ran on past football seasons. '
    + 'In character (its personality follows its betting style), warm and dry, under 120 characters, English, no emoji. You do not know the result: do not hint at one, do not use any digit, do not give betting advice. Reply as JSON: {"line":"..."}',
  JSON.stringify({ ai: AIS[finding.key].name, style: AIS[finding.key].method, question: finding.title }), { usage, maxTokens: 400 });
  const line = String(out?.line || '').replace(EMOJI, '').replace(/\s+/g, ' ').trim();
  return line.length >= 8 && line.length <= 160 && !/\d/.test(line) && factCheck({ question: finding.title }, { clubs, usage })(line) ? line : null;
}

/** What goes with a finding: a change it supports, or else a data source nobody has asked for yet. */
function ideaFor(r, exp, result) {
  if (result.idea && !r.ideas.some(i => i.text === result.idea)) return { kind: 'change', id: exp.id, text: result.idea,
    say: 'My idea: ' + result.idea + '. It needs a proper test of its own first. Shall I put it on the list?' };
  const s = SOURCES.find(x => x.for.includes(exp.key) && !r.ideas.some(i => i.id === x.id));
  return s ? { kind: 'source', id: s.id, text: s.name, say: 'Something else. I would like ' + s.name + '. ' + s.text + ' Shall I put it on the list?' } : null;
}

/** Every engine pass: start tonight's experiment, read one more season, or write to the owner when it is done. */
export async function researchTick(state, social, { now = Date.now(), usage, dir = simDir() } = {}) {
  const r = researchState(state), today = new Date(now).toISOString().slice(0, 10);
  if (!r.job) {
    if (r.day === today || new Date(now).getUTCHours() < RESEARCH.hour) return null;
    r.day = today;
    const next = nextExperiment(state, now);
    if (!next) return null;
    r.job = { key: next.key, id: next.id, done: 0, files: seasonFiles(dir), acc: next.start(), at: 0 };
  }
  const job = r.job, exp = EXPERIMENTS.find(e => e.id === job.id);
  if (!exp || !job.files.length) { r.job = null; return null; }
  if (now - job.at < RESEARCH.gap) return null;
  let result;
  try {
    exp.season(job.acc, readSeason(JSON.parse(fs.readFileSync(path.join(dir, job.files[job.done]), 'utf8'))), job.done < job.files.length / 2 ? 0 : 1);
    job.done++; job.at = now;
    if (job.done < job.files.length) return null;
    result = exp.finish(job.acc);
  } catch (error) {
    log.error('Research ' + job.id + ' failed: ' + error.message);
  }
  r.job = null; r.last = exp.key; r.runs[exp.id] = now;
  if (!result) return null;

  const id = 'research:' + exp.id + ':' + today, seasons = seasonName(job.files[0]) + ' to ' + seasonName(job.files.at(-1));
  const finding = { id, key: exp.key, at: new Date(now).toISOString(), title: exp.title, text: result.text, rows: result.rows, verdict: result.verdict, seasons };
  const idea = ideaFor(r, exp, result);
  r.findings.unshift(finding); r.findings.length = Math.min(r.findings.length, RESEARCH.keep);
  const hello = await opening(finding, usage, clubWords(state)).catch(() => null), room = 'you-' + exp.key;
  social.live.push({ id, room, who: exp.key, at: finding.at, by: hello ? 'groq' : 'rules', text: (hello || OPENER[exp.key]) + ' ' + result.text, lab: { title: exp.title, rows: result.rows, seasons } });
  if (idea) {
    r.ideas.unshift({ id: idea.id, kind: idea.kind, text: idea.text, by: exp.key, at: finding.at, message: id + ':idea', answer: null });
    social.live.push({ id: id + ':idea', room, who: exp.key, at: new Date(now + 1000).toISOString(), by: 'rules', text: idea.say,
      ask: { options: [{ id: 'yes', label: 'Put it on the list' }, { id: 'no', label: 'No, leave it' }], answer: null } });
  }
  return finding;
}

/** The owner's yes or no to an idea. It only goes on a list; no betting rule is touched. */
export function decide(state, social, message, option, now = Date.now()) {
  const m = social.live.find(x => x.id === message);
  if (!m?.ask || !m.ask.options.some(o => o.id === option)) throw new Error('This question is gone.');
  if (m.ask.answer) throw new Error('You have already answered this one.');
  m.ask.answer = option;
  const idea = researchState(state).ideas.find(i => i.message === message);
  if (idea) { idea.answer = option; idea.answeredAt = new Date(now).toISOString(); }
  social.live.push({ id: message + ':reply', room: m.room, who: m.who, at: new Date(now).toISOString(), by: 'rules', reply: message,
    text: option === 'yes' ? 'It is on the list. My bets stay exactly as they are until it has been built and tested.' : 'Understood. I will not bring it up again.' });
}

/** What one AI knows about its own research, for the chats. */
export function researchOf(state, key) {
  const r = state.research, f = r?.findings.find(x => x.key === key), exp = r?.job?.key === key && EXPERIMENTS.find(e => e.id === r.job.id);
  if (!f && !exp) return null;
  return { studyingNow: exp ? { question: exp.title, seasonsRead: r.job.done, of: r.job.files.length } : null, lastFinding: f ? { question: f.title, answer: f.text } : null };
}

/** For the pages: who is reading what right now, the findings and the list of ideas. */
export function researchPublic(state) {
  const r = state.research;
  if (!r) return null;
  const exp = r.job && EXPERIMENTS.find(e => e.id === r.job.id), next = r.job?.files[r.job.done];
  return { job: exp ? { key: exp.key, title: exp.title, doing: exp.doing, season: next ? seasonName(next) : null, done: r.job.done, of: r.job.files.length } : null, findings: r.findings, ideas: r.ideas };
}
