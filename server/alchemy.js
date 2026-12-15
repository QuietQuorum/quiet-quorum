// The Alchemist's laboratory: what an idea for a betting strategy is, how it is practised and how it is examined.
// Pure: no files, no clock, no state (that is server/alchemist.js). Used for past seasons and for live matches alike.
//
// The danger is fooling yourself: out of a thousand ideas, dozens look brilliant on old seasons by luck alone. So:
// - ideas are invented and practised on PRACTICE seasons only; the EXAM seasons are never read by the search;
// - an idea gets one exam in its life, and so does every idea that would have made nearly the same bets;
// - the pass mark rises with every exam ever taken, so trying long enough does not help;
// - every condition can be checked before kick-off, live too. Price moves are left out: the old files have only the first
//   and the last price, and a strategy built on the last one would be looking into the future.
import { powerDevig } from './ai/math.js';

export const PRACTICE = ['1213', '1314', '1415', '1516', '1617', '1718', '1819', '1920', '2021', '2122'];
export const EXAM = ['2223', '2324', '2425', '2526'];
export const LAB_LEAGUES = { E0: 'Premier League', SP1: 'LaLiga', D1: 'Bundesliga', I1: 'Serie A', F1: 'Ligue 1', N1: 'Eredivisie', P1: 'Liga Portugal', B1: 'Belgian league', T1: 'Turkish league', SC0: 'Scottish league', G1: 'Greek league' };
const CODES = Object.keys(LAB_LEAGUES), TOP5 = ['E0', 'SP1', 'D1', 'I1', 'F1'];
/** Leagues with a sharp price and several bookmakers in the live feed (the free Odds API plan). */
export const SHARP_LEAGUES = ['E0', 'SP1'];
const BETS = ['home', 'draw', 'away', 'over', 'under'];
const DAY = 86400000;
const three = (r, i) => [r[i], r[i + 1], r[i + 2]];
const fair = prices => prices.every(p => p > 1) ? powerDevig(prices)?.probabilities || null : null;

/* --------------------------------------------------- what is known --- */

/** Form of a team from its league games this season, newest last: [{ t, gf, ga }]. Null before its third game. */
export function formOf(games, t) {
  const last = games.slice(-5);
  if (last.length < 3) return null;
  return { points: last.reduce((s, g) => s + (g.gf > g.ga ? 3 : g.gf === g.ga ? 1 : 0), 0) / last.length, goals: last.reduce((s, g) => s + g.gf + g.ga, 0) / last.length,
    rest: (t - last.at(-1).t) / DAY };
}

/** One season file as matches with what was known before kick-off. Columns: make-sim-data.js. */
export function readMatches(file) {
  const past = new Map();
  return file.rows.map(r => {
    const [league, minutes, home, away, hg, ag] = r, t = minutes * 60000, ids = [league + home, league + away];
    const form = ids.map(id => formOf(past.get(id) || [], t));
    ids.forEach((id, i) => { if (!past.has(id)) past.set(id, []); past.get(id).push({ t, gf: i ? ag : hg, ga: i ? hg : ag }); });
    const sharp = [...(fair(three(r, 14)) || [0, 0, 0]), ...(fair([r[17], r[18]]) || [0, 0])], close = [...(fair(three(r, 21)) || [0, 0, 0]), ...(fair([r[24], r[25]]) || [0, 0])];
    return { league, t, season: file.season, month: new Date(t).getUTCMonth() + 1, form, one: r.slice(6, 11), best: [...three(r, 28), 0, 0], sharp, close,
      won: [hg > ag, hg === ag, hg < ag, hg + ag > 2.5, hg + ag < 2.5] };
  });
}

/* ----------------------------------------------------------- ideas --- */

// What an idea may ask about a match. `self` is the backed team, `opp` the other one.
const ASK = {
  selfForm: { values: [0.8, 1.2, 1.6, 2, 2.4], of: (m, i) => m.form[i === 2 ? 1 : 0]?.points, bets: [0, 2] },
  oppForm: { values: [0.6, 1, 1.4, 1.8, 2.2], of: (m, i) => m.form[i === 2 ? 0 : 1]?.points, bets: [0, 2] },
  selfRest: { values: [4, 5.5, 7.5, 10], of: (m, i) => m.form[i === 2 ? 1 : 0]?.rest, bets: [0, 2] },
  oppRest: { values: [4, 5.5, 7.5, 10], of: (m, i) => m.form[i === 2 ? 0 : 1]?.rest, bets: [0, 2] },
  goals: { values: [2, 2.4, 2.8, 3.2, 3.6], of: m => m.form[0] && m.form[1] ? (m.form[0].goals + m.form[1].goals) / 2 : undefined, bets: [1, 3, 4] },
  gap: { values: [0.2, 0.6, 1], of: m => m.form[0] && m.form[1] ? Math.abs(m.form[0].points - m.form[1].points) : undefined, bets: [1, 3, 4] },
  edge: { values: [0, 0.01, 0.02, 0.03, 0.05], of: (m, i, price) => m.sharp[i] ? m.sharp[i] * price - 1 : undefined, bets: [0, 1, 2, 3, 4], sharp: true },
};
const ORDER = Object.keys(ASK);
const PARTS = { start: [7, 8, 9, 10], middle: [11, 12, 1, 2], end: [3, 4, 5, 6] };
const PRICES = [1.1, 1.25, 1.4, 1.6, 1.8, 2, 2.3, 2.7, 3.2, 4, 5, 7];
const GROUPS = [CODES, TOP5, CODES.filter(c => !TOP5.includes(c)), ...CODES.map(c => [c])];

/** The price an idea would take on a match, or 0 when the match does not fit. */
export function priceFor(idea, m) {
  if (!idea.leagues.includes(m.league)) return 0;
  const i = idea.bet, price = (idea.book === 'best' ? m.best : m.one)[i];
  if (!(price >= idea.lo && price <= idea.hi)) return 0;
  if (idea.part && !PARTS[idea.part].includes(m.month)) return 0;
  for (const c of idea.ask) {
    const v = ASK[c.k].of(m, i, price);
    if (!(c.min ? v >= c.v : v <= c.v)) return 0;
    // Far above the sharp price is a typing mistake in the file, not a gift.
    if (c.k === 'edge' && v > 0.12) return 0;
  }
  return price;
}

const usable = idea => {
  const sharp = idea.book === 'best' || idea.ask.some(c => ASK[c.k].sharp);
  return idea.lo < idea.hi && idea.ask.every(c => ASK[c.k].bets.includes(idea.bet)) && (!sharp || idea.leagues.every(l => SHARP_LEAGUES.includes(l))) && !(idea.book === 'best' && idea.bet > 2)
    // The best price of all bookmakers is only a fair test next to the sharp price.
    && !(idea.book === 'best' && !idea.ask.some(c => c.k === 'edge'));
};

const any = (list, rnd) => list[Math.floor(rnd() * list.length)];
function randomAsk(bet, rnd) {
  const k = any(Object.keys(ASK).filter(k => ASK[k].bets.includes(bet)), rnd);
  return { k, min: k === 'edge' || rnd() < 0.5, v: any(ASK[k].values, rnd) };
}
const tidy = idea => {
  const seen = new Set();
  idea.ask = idea.ask.filter(c => !seen.has(c.k + c.min) && seen.add(c.k + c.min)).slice(0, 3).sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k) || b.min - a.min);
  if (idea.book === 'best' || idea.ask.some(c => ASK[c.k].sharp)) idea.leagues = idea.leagues.filter(l => SHARP_LEAGUES.includes(l)).length ? idea.leagues.filter(l => SHARP_LEAGUES.includes(l)) : [...SHARP_LEAGUES];
  return idea;
};

/** An idea from nothing. */
export function randomIdea(rnd) {
  for (;;) {
    const bet = Math.floor(rnd() * 5), a = Math.floor(rnd() * (PRICES.length - 2)), b = Math.min(PRICES.length - 1, a + 1 + Math.floor(rnd() * 4));
    const idea = tidy({ bet, book: rnd() < 0.15 ? 'best' : 'one', leagues: [...any(GROUPS, rnd)], lo: PRICES[a], hi: PRICES[b], part: rnd() < 0.2 ? any(Object.keys(PARTS), rnd) : null,
      ask: Array.from({ length: Math.floor(rnd() * 3) + (rnd() < 0.7 ? 1 : 0) }, () => randomAsk(bet, rnd)), from: null });
    if (usable(idea)) return idea;
  }
}

/** A small change to an idea that did well in practice. */
export function twist(parent, rnd) {
  for (let i = 0; i < 20; i++) {
    const idea = { ...parent, leagues: [...parent.leagues], ask: parent.ask.map(c => ({ ...c })) }, what = Math.floor(rnd() * 6);
    const step = v => PRICES[Math.max(0, Math.min(PRICES.length - 1, PRICES.findIndex(p => p >= v) + (rnd() < 0.5 ? -1 : 1)))];
    if (what === 0) idea.lo = step(idea.lo);
    if (what === 1) idea.hi = step(idea.hi);
    if (what === 2) idea.ask.push(randomAsk(idea.bet, rnd));
    if (what === 3 && idea.ask.length) idea.ask.splice(Math.floor(rnd() * idea.ask.length), 1);
    if (what === 4) idea.leagues = [...any(GROUPS, rnd)];
    if (what === 5 && idea.ask.length) { const c = any(idea.ask, rnd); c.v = any(ASK[c.k].values, rnd); }
    if (usable(tidy(idea)) && sign(idea) !== sign(parent)) return idea;
  }
  return randomIdea(rnd);
}
export const sign = i => [i.bet, i.book, i.leagues.join('+'), i.lo, i.hi, i.part || '', ...i.ask.map(c => c.k + (c.min ? '>' : '<') + c.v)].join('|');

const all = [...CODES], e = (k, min, v) => ({ k, min, v });
/** What the others do, boiled down to an idea: where the Alchemist starts. */
export const BORROWED = [
  { from: 'favSingles', bet: 0, book: 'one', leagues: all, lo: 1.1, hi: 1.8, part: null, ask: [] },
  { from: 'favorites', bet: 2, book: 'one', leagues: all, lo: 1.1, hi: 1.8, part: null, ask: [] },
  { from: 'reborn', bet: 0, book: 'one', leagues: TOP5, lo: 1.1, hi: 1.8, part: null, ask: [e('selfForm', true, 2)] },
  { from: 'slips', bet: 0, book: 'one', leagues: TOP5, lo: 1.25, hi: 2.3, part: null, ask: [] },
  { from: 'sharpSingles', bet: 0, book: 'best', leagues: [...SHARP_LEAGUES], lo: 1.25, hi: 5, part: null, ask: [e('edge', true, 0.01)] },
  { from: 'skeptic', bet: 2, book: 'best', leagues: [...SHARP_LEAGUES], lo: 1.25, hi: 5, part: null, ask: [e('edge', true, 0.02)] },
  { from: 'price', bet: 1, book: 'best', leagues: [...SHARP_LEAGUES], lo: 1.25, hi: 5, part: null, ask: [e('edge', true, 0.03)] },
  { from: 'poisson', bet: 3, book: 'one', leagues: all, lo: 1.4, hi: 2.3, part: null, ask: [e('goals', true, 3.2)] },
  { from: 'elo', bet: 2, book: 'one', leagues: all, lo: 1.8, hi: 4, part: null, ask: [e('selfForm', true, 2), e('oppForm', false, 1)] },
];

/* ------------------------------------------------------- measuring --- */

/** Every bet an idea would have made: results of 1 unit each. `matches` may come from several seasons. */
export function replay(idea, matches) {
  const bets = [];
  matches.forEach((m, at) => { const price = priceFor(idea, m); if (price) bets.push({ at, season: m.season, price, won: m.won[idea.bet], close: m.close[idea.bet] }); });
  return bets;
}
const gain = b => b.won ? b.price - 1 : -1;
/** Upper tail of the normal curve. */
export function tail(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? p : 1 - p;
}

/**
 * The numbers of a list of bets. `luck` = the chance to do at least this well with bets that only break even
 * (kinder than reality: without an edge, the bookmaker's margin makes them lose).
 */
export function measure(bets) {
  const n = bets.length;
  if (!n) return { n: 0, won: 0, profit: 0, roi: 0, luck: 1, seasons: [], withoutBest: 0, close: null, odds: 0 };
  const profit = bets.reduce((s, b) => s + gain(b), 0), spread = Math.sqrt(bets.reduce((s, b) => s + b.price - 1, 0));
  const seasons = [...new Set(bets.map(b => b.season))].map(season => { const own = bets.filter(b => b.season === season); return { season, n: own.length, profit: own.reduce((s, b) => s + gain(b), 0) }; });
  const best = bets.map(gain).sort((a, b) => b - a).slice(0, 5).reduce((s, g) => s + Math.max(0, g), 0), known = bets.filter(b => b.close);
  return { n, won: bets.filter(b => b.won).length, profit, roi: profit / n, luck: tail(profit / spread), z: profit / spread, seasons, withoutBest: profit - best,
    close: known.length ? known.reduce((s, b) => s + b.close * b.price - 1, 0) / known.length : null, odds: bets.reduce((s, b) => s + b.price, 0) / n };
}

/** Good enough in practice to sit the exam? A strict door too, because hundreds of ideas are tried every night. */
export const DOOR = { n: 250, perSeason: 15, luck: 0.01, seasons: 7 };
export const ready = m => m.n >= DOOR.n && m.luck <= DOOR.luck && m.seasons.filter(s => s.profit > 0).length >= DOOR.seasons && m.withoutBest > 0;

/* ------------------------------------------------------------ exam --- */

export const RULES = { n: 100, seasons: 3, luck: 0.01, lifetime: 0.05 };
/** The luck allowed in exam number k: 1% for the first five, then less and less. */
export const passMark = k => Math.min(RULES.luck, RULES.lifetime / Math.max(1, k));

/** Marks an idea's bets on the exam seasons. number = how many exams were taken, this one included. All five must hold. */
export function examine(bets, number) {
  const m = measure(bets), mark = passMark(number), plus = m.seasons.filter(s => s.profit > 0).length;
  const checks = [
    { id: 'n', ok: m.n >= RULES.n },
    { id: 'luck', ok: m.luck <= mark },
    { id: 'seasons', ok: plus >= RULES.seasons },
    { id: 'best', ok: m.withoutBest > 0 },
    { id: 'close', ok: m.close !== null && m.close > 0 },
  ];
  return { ...m, mark, plus, checks, passed: checks.every(c => c.ok) };
}

/** Share of the smaller list of bets that both ideas would have made. */
export function overlap(a, b, betA, betB) {
  if (betA !== betB || !a.length || !b.length) return 0;
  const set = new Set(a.map(x => x.at));
  return b.filter(x => set.has(x.at)).length / Math.min(a.length, b.length);
}

/* ----------------------------------------------------------- words --- */

const pl = { home: 'the home team', draw: 'the draw', away: 'the away team', over: 'over 2.5 goals', under: 'under 2.5 goals' };
const leaguesIn = l => l.length === CODES.length ? 'all 11 leagues' : l.join() === TOP5.join() ? 'the five big leagues' : l.length === 6 ? 'the six smaller leagues' : l.map(c => LAB_LEAGUES[c]).join(' and ');
const each = v => Math.round(v * 5);   // points a game -> points in the last five
const SAY = {
  selfForm: c => 'it took ' + (c.min ? 'at least ' : 'at most ') + each(c.v) + ' points from its last 5', oppForm: c => 'the opponent took ' + (c.min ? 'at least ' : 'at most ') + each(c.v) + ' points from its last 5',
  selfRest: c => 'its last league game was ' + (c.min ? 'more' : 'less') + ' than ' + c.v + ' days ago', oppRest: c => 'the opponent’s last league game was ' + (c.min ? 'more' : 'less') + ' than ' + c.v + ' days ago',
  goals: c => 'their recent games had ' + (c.min ? 'at least ' : 'at most ') + c.v + ' goals on average', gap: c => 'their form differs by ' + (c.min ? 'at least ' : 'at most ') + each(c.v) + ' points over 5 games',
  edge: c => 'the price is ' + (c.v ? 'at least ' + Math.round(c.v * 100) + '% ' : '') + 'above the sharp one',
};
/** An idea in one sentence. */
export function describe(idea) {
  const ask = idea.ask.map(c => SAY[c.k](c)), when = idea.part && { start: 'from July to October', middle: 'from November to February', end: 'from March to June' }[idea.part];
  return 'Back ' + pl[BETS[idea.bet]] + ' at odds ' + idea.lo.toFixed(2) + ' to ' + idea.hi.toFixed(2) + ' in ' + leaguesIn(idea.leagues) + (when ? ', ' + when : '')
    + (ask.length ? ', when ' + (ask.length > 1 ? ask.slice(0, -1).join(', ') + ' and ' + ask.at(-1) : ask[0]) : '') + (idea.book === 'best' ? '. Always at the best price of all bookmakers' : '') + '.';
}

/* ---------------------------------------------------------- search --- */

/** Ideas are kept in drawers by what they bet on, so one good family cannot crowd out the rest. */
export const drawerOf = i => i.book + ':' + BETS[i.bet];
export const KEEP = 6;

/**
 * One round of inventing and practising. shelf: { [drawer]: [{ idea, sign, z, n, roi }] }, best first, changed in place.
 * examined: ideas that had their exam (they and their near twins are not kept). Returns the number of ideas tried.
 */
/** `note(entry)`, when given, hears about every new idea tried: { idea, how, n, roi, verdict } (verdict: few, twin, lost, luck, ready). */
export function invent(shelf, matches, rnd, { tries, borrowed = [], examined = [], note = () => {} }) {
  const banned = examined.map(idea => ({ idea, bets: replay(idea, matches) })), known = new Set([...Object.values(shelf).flat().map(s => s.sign), ...examined.map(sign)]);
  const queue = [...borrowed];
  for (let k = 0; k < tries; k++) {
    const drawers = Object.keys(shelf), roll = rnd(), from = drawers.length && roll < 0.55 ? any(shelf[any(drawers, rnd)], rnd) : null;
    const lent = queue.shift(), idea = lent || (from ? twist(from.idea, rnd) : randomIdea(rnd)), id = sign(idea), how = lent ? 'borrowed' : from ? 'twist' : 'new';
    if (known.has(id)) continue;
    known.add(id);
    const bets = replay(idea, matches);
    if (bets.length < DOOR.n) { note({ idea, how, n: bets.length, roi: null, verdict: 'few' }); continue; }
    if (banned.some(b => overlap(b.bets, bets, b.idea.bet, idea.bet) > 0.5)) { note({ idea, how, n: bets.length, roi: null, verdict: 'twin' }); continue; }
    const m = measure(bets), list = shelf[drawerOf(idea)] ||= [];
    note({ idea, how, n: m.n, roi: m.roi, verdict: ready(m) ? 'ready' : m.profit <= 0 ? 'lost' : 'luck' });
    list.push({ idea, sign: id, z: Math.round(m.z * 1000) / 1000, n: m.n, roi: Math.round(m.roi * 1e4) / 1e4, ready: ready(m) });
    list.sort((a, b) => b.z - a.z); list.length = Math.min(list.length, KEEP);
  }
  return tries;
}
/** The idea that should sit the next exam: the best of those that are ready, or null. */
export const candidate = shelf => Object.values(shelf).flat().filter(s => s.ready).sort((a, b) => b.z - a.z)[0] || null;
export const closest = shelf => Object.values(shelf).flat().sort((a, b) => b.z - a.z)[0] || null;

/** A small repeatable random generator. */
export function dice(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
