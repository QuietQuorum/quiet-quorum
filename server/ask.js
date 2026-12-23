// "What do you guys think about Braga @ 1.46, Inter @1.87?": the matches and prices in the owner's chat messages,
// and what every AI in the room makes of them. Votes, reasons and chances come from the rules and models the AIs
// bet with; Groq only puts them into sentences (chatroom.js), and its numbers are checked against these.
import { COUNCIL_KEYS } from '../src/services/aiCatalog.js';
import { plain, teamKeys } from '../src/services/copySlip.js';
import { EARLY, LIVE, halfChance } from './ai/firstHalf.js';
import { LADDERS } from './ai/ladder.js';
import { marketProbability, predict } from './ai/ratings.js';
import { SKEPTIC, readOptions } from './ai/strategies.js';
import { families, modelView, opinion, weights } from './council.js';
import { scoutReport } from './scouts.js';

const HOUR = 3600000, DAY = 24 * HOUR;
export const ASK = { maxPicks: 8, panel: 4, everyone: 12, maxText: 260 };
const pct = v => Math.round(v * 100) + '%';
const r4 = v => Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null;
const has = Number.isFinite;

/* ---------------------------------------------- matches in a message --- */

// Club names that are also everyday words: they count only next to a price or together with the opponent.
const COMMON = new Set(['nice', 'reading', 'lens', 'como', 'hull', 'bath', 'sion', 'angers', 'brest', 'start', 'fire', 'crew', 'hearts', 'derby', 'wednesday', 'forest', 'palace',
  'orient', 'stars', 'eagles', 'lions', 'america', 'nations', 'power', 'victoria', 'strongest', 'central', 'coast', 'western', 'eastern', 'national', 'general', 'league', 'sport', 'sports',
  'football', 'always', 'ready', 'rapid', 'progress', 'motor', 'fortune', 'chance', 'great', 'black', 'white', 'green', 'ahead', 'sunday', 'monday', 'phoenix', 'river', 'plate', 'world', 'women', 'under', 'final']);
const OVER = new Set(['over', 'peste']), UNDER = new Set(['under', 'sub']), DRAW = new Set(['draw', 'x', 'egal', 'remiza', 'tie']);
// Kinds of bets nobody here can work out.
const OTHER = new Set(['gg', 'ng', 'btts', 'ambele', 'handicap', 'corner', 'corners', 'cornere', 'cards', 'cartonase', 'repriza', 'pauza', 'half', 'marcheaza', 'scorer']);
// Words around a price that are not part of a club's name.
const FILLER = new Set(('and si cu with at la odds odd cota cote plus then what do does you guys think about of on the a an i im me my is are it this that these for to in from pe ce cum ziceti zici parere credeti crezi despre un o '
  + 'bet bets pariu pariez bilet ticket slip total totala stake miza ron lei win wins to castiga wins victorie ok hey hi salut baieti also or sau maybe today tonight tomorrow azi maine diseara vs v how good value price prices pret '
  + 'gol goal prima repriza pauza first 1st half time ht fh 1h before intai fara no se da marcheaza over under peste sub goals goluri draw egal x like would should can could pick picks single double combo acca').split(' '));

// "gol in prima repriza", "goal in the first half", "peste 0.5 la pauza", "over 1.5 HT".
const FIRST_HALF = /\bprima (repriza|jumatate|parte)\b|\bgol\w* (in |pe |la )?prima\b|\brepriza (1|i|unu|intaia?)\b|\b(first|1st) half\b|\bhalf ?time\b|\bbefore (the )?(break|half)\b|\b(ht|fh|1h)\b|\bpauza\b/;
const wordsOf = text => plain(text).replace(/&/g, ' and ').match(/\d+[.,]\d+|[a-z0-9]+/g) || [];
const num = t => Number(String(t).replace(',', '.'));
/** An odds-like number: 1.46, 1,87. A kick-off time such as 21.30 is not one. */
function isPrice(t) {
  if (!/^\d{1,2}[.,]\d{1,2}$/.test(t || '')) return false;
  const v = num(t), [h, m] = t.split(/[.,]/);
  return v >= 1.01 && v <= 60 && !(Number(h) >= 12 && Number(h) <= 23 && m.length === 2 && Number(m) < 60 && Number(m) % 5 === 0);
}

/** A goal (or none) before half-time in these words: { side, line, at } where `at` is the place of the line, or null. */
function firstHalfGoal(words) {
  const t = words.join(' ');
  if (!FIRST_HALF.test(t) || /\b(gg|ng|btts|ambele|both|corner\w*|cards?|cartonase|handicap|scorer|marcator)\b/.test(t)) return null;
  const at = words.findIndex((w, i) => /^[0-2][.,]5$/.test(w) && (/^0/.test(w) || OVER.has(words[i - 1]) || UNDER.has(words[i - 1])));
  if (at < 0 && !/\bgo(l|luri|al|als)\b|\bse (da|marcheaza|inscrie)\b/.test(t)) return null;   // who leads at half-time is another bet
  return { side: words.some(w => UNDER.has(w)) || /\b(fara|no|niciun|nici un|without( a)?) go/.test(t) ? 'under' : 'over', line: at < 0 ? 0.5 : num(words[at]), at };
}

const begun = (m, now) => (m.statusName && m.statusName !== 'STATUS_SCHEDULED') || Date.parse(m.commence_time) <= now;
const quotesOf = (m, now, { market, side, line }) => readOptions(m, now).filter(o => o.market === market && o.side === side && (market === 'h2h' || o.line === line));
const mainPrice = quotes => ([...quotes].filter(o => !/exchange/i.test(o.bookmaker)).sort((a, b) => b.price - a.price)[0] || quotes[0])?.price;

/** Every club name in the words: { at, end, common, options: [{ m, side }] }, the longest name first. */
function findTeams(words, matches) {
  const teams = matches.flatMap(m => [['home', m.home_team], ['away', m.away_team]].map(([side, team]) => {
    const k = teamKeys(team);
    return { m, side, keys: [...k.strong.map(s => [s.split(' '), 2]), ...k.weak.map(w => [[w], 1]), ...k.short.filter(w => !FILLER.has(w)).map(w => [[w], 0.5])] };
  }));
  const hits = [];
  for (let i = 0; i < words.length; i++) {
    let options = [], size = 0, force = 0;
    for (const t of teams) for (const [key, strength] of t.keys) {
      if (key.length < size || (key.length === size && strength < force) || !key.every((w, j) => words[i + j] === w)) continue;
      if (key.length > size || strength > force) { options = []; size = key.length; force = strength; }
      if (!options.some(o => o.m === t.m && o.side === t.side)) options.push({ m: t.m, side: t.side });
    }
    if (options.length) { hits.push({ at: i, end: i + size, common: force < 1 || (size === 1 && COMMON.has(words[i])), options }); i += size - 1; }
  }
  const meets = (a, b) => a && b && a.options.some(x => b.options.some(y => x.m === y.m && x.side !== y.side));
  return hits.filter((h, i) => !h.common || isPrice(words[h.end]) || isPrice(words[h.end + 1]) || meets(h, hits[i - 1]) || meets(h, hits[i + 1]));
}

/**
 * The picks in a free text, in order: { picks: [{ match, market, side, line, price, other }], unknown: ["bragga"] }.
 * A club alone means "to win"; two clubs of one match without a pick leave `side` null. `unknown` = names next to a price that fit no match.
 */
export function readPicks(text, matches, now = Date.now()) {
  // "2.50 ron" is money, not a price.
  const words = wordsOf(String(text).replace(/\d+(?:[.,]\d+)?\s*(?:ron|lei|eur|euro)\b/gi, ' ')), hits = findTeams(words, matches), groups = [];
  for (let i = 0; i < hits.length; i++) {
    const a = hits[i], b = hits[i + 1];
    const both = b && b.at - a.end <= 2 && !words.slice(a.end, b.at).some(isPrice) ? a.options.filter(x => b.options.some(y => y.m === x.m && y.side !== x.side)) : [];
    if (both.length) { groups.push({ at: a.at, end: b.end, options: both, both: true }); i++; } else groups.push({ at: a.at, end: a.end, options: a.options });
  }
  // "1.46 Braga, 1.87 Inter": the prices stand before the names.
  const last = groups.at(-1), firstPrice = words.findIndex(isPrice);
  const before = last && firstPrice >= 0 && firstPrice < groups[0].at && !words.slice(last.end).some(isPrice);
  const used = new Set(), picks = [], part = i => words.slice(groups[i].end, groups[i + 1]?.at ?? words.length);
  // "Goal in the first half in A, B and C" and "A, B, C: goal in the first half" mean all of them.
  const halves = groups.map((_, i) => firstHalfGoal(part(i))), opening = groups.length ? firstHalfGoal(words.slice(0, groups[0].at)) : null;
  const plainName = i => !part(i).some(w => isPrice(w) || DRAW.has(w) || OVER.has(w) || UNDER.has(w));
  const all = opening || (halves.at(-1) && halves.slice(0, -1).every((h, i) => !h && plainName(i)) ? halves.at(-1) : null);
  if (opening?.at >= 0) used.add(opening.at);
  groups.forEach((g, i) => {
    const from = before ? (groups[i - 1]?.end ?? 0) : g.end, to = before ? g.at : groups[i + 1]?.at ?? words.length;
    const after = words.slice(g.end, groups[i + 1]?.at ?? words.length);
    // "PSG Monaco over 2.5", or "over 2.5 in PSG Monaco" when it opens the message.
    const goalIn = (a, b) => { for (let k = a; k < b - 1; k++) if ((OVER.has(words[k]) || UNDER.has(words[k])) && /^\d[.,]5$/.test(words[k + 1])) return k; return -1; };
    const half = halves[i] || all;
    if (halves[i]?.at >= 0) used.add(g.end + halves[i].at);
    let goal = half ? -1 : goalIn(g.end, g.end + after.length);
    if (goal < 0 && i === 0 && !half) goal = goalIn(0, g.at);
    const total = half ? { market: 'ht_total', side: half.side, line: half.line } : goal >= 0 ? { market: 'total', side: OVER.has(words[goal]) ? 'over' : 'under', line: num(words[goal + 1]) } : null;
    if (goal >= 0) used.add(goal + 1);
    const at = [...Array(Math.max(0, to - from)).keys()].map(k => k + from).find(k => isPrice(words[k]) && !used.has(k));
    if (at !== undefined) used.add(at);
    const other = !half && after.some(w => OTHER.has(w)), price = at === undefined || other ? null : num(words[at]);
    const h2h = side => ({ market: 'h2h', side });
    // How far the owner's price is from the one in our list, for one outcome.
    const off = (m, pick) => { const p = mainPrice(quotesOf(m, now, { ...pick })); return price && p ? Math.abs(Math.log(price / p)) : null; };
    const rank = o => (begun(o.m, now) ? (o.m.score?.done ? 0 : 3) : 4) + (o.m.bookmakers?.length ? 1 : 0) - Math.min(3, 5 * (off(o.m, total || h2h(o.side)) ?? 0)) - Math.max(0, Date.parse(o.m.commence_time) - now) / (6 * DAY);
    const best = [...g.options].sort((a, b) => rank(b) - rank(a))[0], m = best.m;
    let pick = total;
    if (!pick && after.slice(0, 2).some(w => DRAW.has(w))) pick = h2h('draw');
    if (!pick && g.both) {
      pick = after[0] === '1' ? h2h('home') : after[0] === '2' ? h2h('away') : null;
      const near = ['home', 'draw', 'away'].map(side => [off(m, h2h(side)), side]).filter(([d]) => d !== null && d < 0.25).sort((a, b) => a[0] - b[0])[0];
      pick ||= h2h(near ? near[1] : null);
    }
    pick ||= h2h(best.side);
    if (!picks.some(p => p.match.id === m.id && p.market === pick.market && p.side === pick.side && p.line === pick.line)) picks.push({ match: m, ...pick, price, ...(other && { other }) });
  });
  const unknown = [], marks = [...groups.flatMap(g => [g.end]), ...words.map((w, i) => isPrice(w) ? i + 1 : null).filter(Boolean)];
  // A lone number in a longer sentence is just a number; next to other picks, an @ or in a short message it is a price.
  const betting = picks.length || /@|\b(cota|odds|odd)\b/i.test(text) || words.length <= 5;
  words.forEach((w, i) => {
    if (!betting || !isPrice(w) || used.has(i)) return;
    const start = Math.max(0, ...marks.filter(k => k <= i)), said = words.slice(start, i).filter(x => !FILLER.has(x) && !/^\d/.test(x) && x.length > 1);
    if (said.length) unknown.push(said.slice(-3).join(' '));
  });
  return { picks: picks.slice(0, ASK.maxPicks), unknown: [...new Set(unknown)].slice(0, 4) };
}

/** "Everyone, what do you think?": every AI in the room writes. */
export const asksEveryone = text => /\b(every ?one|every ?body|all of you|you all|each of you|cu totii|toti|toata lumea|fiecare)\b/.test(plain(text));

/* ----------------------------------------------- what the AIs think --- */

// How much more than fair each price hunter wants, as in its own strategy (ai/strategies.js).
const BAR = { price: 0.03, sharpSingles: 0.01, skeptic: SKEPTIC.sharpEdge, unhinged: SKEPTIC.sharpEdge };
/** A price judged against the fair one: what the price hunters do for a living, each with its own bar and words. */
function priceView(key, price, fair) {
  const edge = price * fair - 1, is = (1 / fair).toFixed(2), get = price.toFixed(2), by = Math.max(1, Math.round(Math.abs(edge) * 100)) + '%';
  if (key === 'skeptic' && edge > SKEPTIC.maxEdge) return { vote: -1, why: 'Fair is ' + is + ' and you get ' + get + '? When a price looks that good, somebody made a mistake.' };
  const say = (good, bad, close) => edge >= BAR[key] ? { vote: 1, why: good } : edge <= -0.04 ? { vote: -1, why: bad } : { vote: key === 'skeptic' ? -1 : 0, why: close };
  if (key === 'price') return say('Worth ' + is + ' and you get ' + get + ', ' + by + ' extra. This is what I hunt.', 'It should pay ' + is + ' and you only get ' + get + '. That is ' + by + ' too little.', 'Fair is ' + is + ' and you get ' + get + '. I want at least 3% on top, so I pass.');
  if (key === 'sharpSingles') return say(get + ' beats the fair ' + is + ' by ' + by + '. Good enough for a single.', 'Fair is ' + is + ', so ' + get + ' is a bad deal. Too expensive for me.', 'Fair is ' + is + ' and you get ' + get + '. Too close to call.');
  if (key === 'unhinged') return say(get + ' beats the fair ' + is + '. I would throw it in a parlay with three others.', get + ' for a ' + is + ' shot? Even I have standards.', 'Fair is ' + is + ', you get ' + get + '. Nothing to shout about.');
  return say('I looked for the catch and found none: fair is ' + is + ' and you get ' + get + '.', 'Worth ' + is + ', offered at ' + get + '. The bookmaker thanks you.', 'Fair is ' + is + ' and you get ' + get + '. No better than fair, so as usual I am not convinced.');
}

const HUNTERS = new Set(['price', 'sharpSingles', 'skeptic', 'unhinged']);
const ONLY = {
  comeback: 'I only play half-time turnarounds in Asia.', earlyGoal: 'I only bet on goals before half-time.', liveGoal: 'I only bet on a goal in the first half, while it is being played.',
  alchemist: 'None of my own strategies covers this one.', rationmeal: 'I only follow the council, and it has not sent this one.',
};

/** A goal in the first half is the bet of two of them; null = the usual rules (the others have little to say about it). */
function halfView(key, leg) {
  if (leg.decided) return { vote: 0, why: leg.halfScore ? 'It was ' + leg.halfScore + ' at half-time.' : leg.state === 'live' && leg.scored ? 'There already was a goal, it is ' + leg.score + '.' : 'The first half is over.' };
  if (key !== 'earlyGoal' && key !== 'liveGoal') return null;
  const { half: c, price, need, goals, live } = leg, over = leg.side === 'over', what = leg.line === 0.5 ? (over ? 'one before half-time' : 'none before half-time') : leg.side + ' ' + leg.line + ' before half-time';
  if (key === 'earlyGoal' && live) return { vote: 0, why: 'It has kicked off, so this one belongs to Live Goal now.' };
  if (key === 'liveGoal' && !live) return { vote: 0, why: 'I only come in while it is being played, between minutes ' + LIVE.from + ' and ' + LIVE.to + '. Ask me again then.' };
  if (!has(c)) return { vote: 0, why: 'There is no goals line for it, so I cannot say how many to expect.' };
  const seen = (live ? 'Minute ' + live.minute + ', ' + (live.onTarget ?? 0) + ' shots on target' : goals.toFixed(1) + ' goals expected') + ', so ' + pct(c) + ' for ' + what + '. ';
  if (!has(price)) return { vote: 0, why: seen + 'There is no price yet to set against it.' };
  const at = price.toFixed(2), asks = at + ' needs ' + pct(need);
  // Live the bookmaker keeps more: a usual price is worth 0.85 to 0.92 there (ai/firstHalf.js).
  if (c * price < (live ? LIVE.minValue : 0.95)) return { vote: -1, why: seen + asks + '. Too expensive.' };
  if (live) return live.minute >= LIVE.from && live.minute <= LIVE.to && live.onTarget >= LIVE.minOnTarget ? { vote: 1, why: seen + 'At ' + at + ' that is my kind of bet.' }
    : { vote: 0, why: seen + (live.minute < LIVE.from ? 'Too early for me, I start in minute ' + LIVE.from + '.' : live.minute > LIVE.to ? 'After minute ' + LIVE.to + ' I stay out.' : 'I want ' + LIVE.minOnTarget + ' shots on target first.') };
  if (c * price < EARLY.minValue) return { vote: 0, why: seen + asks + '. Close, but not enough for me.' };
  return over && goals < EARLY.minGoals ? { vote: 0, why: seen + 'The price is fair, but I want at least ' + EARLY.minGoals + ' goals expected.' } : { vote: 1, why: seen + asks + '. Good enough for me.' };
}

/** One AI's view of one leg: { vote: 1 | 0 | -1, why, bet? }. Its own open ticket comes first, then its own rules. */
function viewOf(state, key, leg, match, ctx) {
  const mine = state.tickets.filter(t => t.source === 'ai' && t.strategy === key && t.status === 'pending').flatMap(t => t.selections.filter(s => s.matchId === leg.matchId).map(s => ({ t, s })));
  const alike = mine.filter(({ s }) => (s.market || 'h2h') === leg.market && (leg.market === 'h2h' || s.line === leg.line));
  const same = alike.find(({ s }) => s.side === leg.side), opposite = alike.find(({ s }) => s.side && s.side !== leg.side);
  if (same) return { vote: 1, bet: true, why: 'I have it on an open ticket at ' + Number(same.s.price).toFixed(2) + ', ' + Number(same.t.stake).toFixed(2) + ' RON' + (same.t.selections.length > 1 ? ', with ' + (same.t.selections.length - 1) + ' more pick' + (same.t.selections.length > 2 ? 's' : '') : '') + '.' };
  if (opposite) return { vote: -1, bet: true, why: 'I have money on the other side: ' + opposite.s.selection + ' at ' + Number(opposite.s.price).toFixed(2) + '.' };
  const early = leg.market === 'ht_total' && halfView(key, leg);
  if (early) return early;
  if (leg.state !== 'soon') return { vote: 0, why: leg.state === 'live' ? 'It has already started. I only judge a match before kick-off.' : 'That one is over.' };
  if (ONLY[key]) return { vote: 0, why: ONLY[key] };
  const { price, fair } = leg, winner = leg.market === 'h2h' && leg.side !== 'draw', own = key === 'elo' ? leg.elo : key === 'poisson' ? leg.poisson : null;
  if (LADDERS[key]) {
    const { lo, hi } = LADDERS[key], range = lo.toFixed(2) + ' to ' + hi.toFixed(2);
    return winner && price >= lo && price <= hi ? { vote: 1, why: price.toFixed(2) + ' is the kind of favourite I put on a ladder step (' + range + ').' } : { vote: 0, why: 'Not a ladder step: I want a favourite at ' + range + '.' };
  }
  if (HUNTERS.has(key) && leg.quoted && has(fair)) return priceView(key, price, fair);
  if (key === 'elo' || key === 'poisson') {
    if (!has(own)) return { vote: 0, why: key === 'elo' && !winner && leg.market !== 'h2h' ? 'I rate teams, not goals.' : 'I do not know these teams well enough.' };
    const rival = has(fair) ? fair : leg.need;
    if (!has(rival)) return { vote: 0, why: 'I make it ' + pct(own) + '. There is no price to compare it with yet.' };
    const than = has(fair) ? 'the market ' + pct(fair) : 'the price needs ' + pct(rival);
    return own >= rival + 0.02 ? { vote: 1, why: 'I make it ' + pct(own) + ', ' + than + '. I back it.' } : own <= rival - 0.05 ? { vote: -1, why: 'I only make it ' + pct(own) + ', ' + than + '. Overrated.' }
      : { vote: 0, why: 'I make it ' + pct(own) + ', ' + than + '. Nothing in it.' };
  }
  const born = (state.nursery?.born || []).find(b => b.key === key)?.genome;
  if (born) {
    if (!winner || !has(price) || !has(fair)) return { vote: 0, why: 'Not my kind of bet.' };
    const range = born.lo.toFixed(2) + ' to ' + born.hi.toFixed(2);
    if (price < born.lo || price > born.hi) return { vote: 0, why: 'Outside my range of ' + range + '.' };
    if (born.pick === 'favourite') return fair >= born.minFair ? { vote: 1, why: 'A favourite at ' + pct(fair) + ', inside my range of ' + range + '.' } : { vote: 0, why: pct(fair) + ' is not enough of a favourite for me.' };
    const model = leg[born.source] ?? leg.elo;
    if (!has(model)) return { vote: 0, why: 'I do not know these teams well enough.' };
    const edge = (model + fair) / 2 * price - 1;
    return edge >= born.minEdge ? { vote: 1, why: 'By my numbers it is worth ' + Math.round(edge * 100) + '% more than it costs.' } : { vote: 0, why: 'The price is not good enough for me.' };
  }
  if (!COUNCIL_KEYS.includes(key)) return { vote: 0, why: 'Not my kind of bet.' };
  if (!winner) return { vote: 0, why: 'I only judge who wins.' };
  if (!has(price)) return { vote: 0, why: 'No price yet, so nothing to judge.' };
  if (!has(fair) && !/^reborn|^tester$/.test(key)) return { vote: 0, why: 'No bookmaker in my list has a price for it yet.' };
  const { vote, why } = opinion(key, { match, side: leg.side, price, fair, prices: leg.prices }, ctx);
  return { vote, why };
}

const SIDE = { home: m => m.home_team, away: m => m.away_team, draw: () => 'Draw' };
const product = (legs, f) => legs.every(l => has(f(l))) ? r4(legs.reduce((p, l) => p * f(l), 1)) : null;

/** Expected goals by the Poisson ratings. */
const meanGoals = matrix => matrix ? matrix.reduce((s, row, h) => s + row.reduce((r, p, a) => r + (h + a) * p, 0), 0) : null;
/** The numbers of a first-half goal. `q` = what firstHalfPrices.js found: { over, under, goals } or { half: [1, 0] }. */
function halfNumbers(m, { side, line }, q = {}, matrix, soon) {
  const over = side === 'over', own = v => has(v) ? (over ? v : 1 - v) : null, model = meanGoals(matrix), goals = has(q.goals) ? q.goals : model;
  const live = m.statusName === 'STATUS_FIRST_HALF' && m.live && has(m.live.minute) ? { minute: m.live.minute, scored: m.live.home + m.live.away, onTarget: m.live.onTarget } : null;
  const decided = !soon && (!live || live.scored > line), main = line === 0.5 && q.over > 1 && q.under > 1;
  return { price: line === 0.5 ? (over ? q.over : q.under) ?? null : null, fair: main ? (over ? 1 / q.over : 1 / q.under) / (1 / q.over + 1 / q.under) : null, poisson: soon && has(model) ? own(halfChance(model, line)) : null,
    extra: { half: decided || !has(goals) ? null : r4(own(halfChance(goals, line, live))), ...(has(goals) && { goals: Math.round(goals * 10) / 10 }), ...(live && { live, scored: live.scored }), ...(q.half && { halfScore: q.half.join('-') }), ...(decided ? { decided: true } : { open: true }) } };
}

/**
 * Everything the room knows about the picks: the numbers of each leg, every member's vote, and the ticket as a whole.
 * ctx: { now, models, standings, tips, halves } (halves: Map of match id to firstHalfOf(), for first-half goals). Saved with the answer and shown under it as a card.
 */
export function checkPicks(state, members, { picks, unknown = [] }, ctx) {
  const view = { ...ctx, model: modelView(ctx.models) };
  const legs = picks.map(p => {
    const m = p.match, model = predict(ctx.models, m), pick = { market: p.market, side: p.side, line: p.line };
    const chances = o => ({ quotes: quotesOf(m, ctx.now, o), elo: o.market === 'h2h' ? model?.elo?.[o.side] : undefined, poisson: model?.poisson ? marketProbability(model.poisson.matrix, o) : undefined });
    // No pick given: the favourite, by the bookmaker or else by the ratings.
    if (!pick.side) pick.side = ['home', 'away'].map(side => { const c = chances({ market: 'h2h', side }); return [c.quotes[0]?.fair ?? c.elo ?? 0, side]; }).sort((a, b) => b[0] - a[0])[0][1];
    const first = pick.market === 'ht_total' ? halfNumbers(m, pick, ctx.halves?.get(m.id), model?.poisson?.matrix, !begun(m, ctx.now)) : null;
    const { quotes, elo, poisson } = first ? { quotes: [], poisson: first.poisson } : chances(pick), fair = first ? first.fair : quotes.length ? quotes.reduce((s, o) => s + o.fair, 0) / quotes.length : null;
    const quoted = has(p.price) && p.price > 1, price = quoted ? p.price : first ? first.price : mainPrice(quotes) ?? null;
    const off = /POSTPONED|CANCEL|ABANDON|SUSPEND/.test(m.statusName || ''), state3 = off ? 'off' : !begun(m, ctx.now) ? 'soon' : m.score?.done ? 'done' : 'live';
    const halfLabel = first && (pick.line === 0.5 ? (pick.side === 'over' ? 'A goal' : 'No goal') : (pick.side === 'over' ? 'Over ' : 'Under ') + pick.line + ' goals') + ' in the first half';
    const team = first ? m.home_team + ' vs ' + m.away_team : pick.market === 'total' ? (pick.side === 'over' ? 'Over ' : 'Under ') + pick.line + ' goals' : pick.side === 'draw' ? 'Draw' : SIDE[pick.side](m);
    const leg = { matchId: m.id, title: m.home_team + ' vs ' + m.away_team, competition: m.sport_title, kickoff: m.commence_time, ...pick, team, label: first ? halfLabel : pick.market === 'h2h' && pick.side !== 'draw' ? team + ' to win' : team,
      price, quoted, need: has(price) ? r4(1 / price) : null, fair: r4(fair), elo: r4(elo), poisson: r4(poisson), state: state3, ...(m.score && { score: m.score.home + '-' + m.score.away, clock: m.score.done ? undefined : m.score.clock }),
      ...first?.extra, ...(p.other && { other: true }), ...(!p.side && { asked: 'match' }) };
    const full = { ...leg, prices: quotes.map(o => o.price) };
    leg.votes = members.map(key => ({ key, ...viewOf(state, key, full, m, view) }));
    if (state3 === 'soon') leg.scouts = scoutReport(state, m).flags.slice(0, 3).map(f => f.text);
    leg.form = [m.homeId, m.awayId].map(id => (ctx.models?.records?.get(id)?.last || []).filter(g => ctx.now - g.date <= 100 * DAY).map(g => (g.gf > g.ga ? 'W' : g.gf < g.ga ? 'L' : 'D') + ' ' + g.gf + '-' + g.ga).join(', '));
    return leg;
  });
  const out = { legs, unknown }, open = legs.filter(l => l.state === 'soon');
  if (legs.length > 1 && product(legs, l => l.price)) Object.assign(out, { odds: Math.round(product(legs, l => l.price) * 100) / 100, fair: product(legs, l => l.fair), elo: product(legs, l => l.elo), ...(legs.every(l => l.market === 'ht_total') && { half: product(legs, l => l.half) }) });
  if (out.odds) out.need = r4(1 / out.odds);
  if (open.length > 1) {
    // The leg most likely to go wrong, and the one whose price is furthest below fair.
    const chance = l => l.fair ?? l.half ?? l.elo, known = open.filter(l => has(chance(l)));
    if (known.length > 1) out.weak = known.reduce((a, b) => chance(b) < chance(a) ? b : a).matchId;
    const dear = open.filter(l => has(l.fair) && has(l.price) && l.fair * l.price - 1 <= -0.03);
    if (dear.length) out.dear = dear.reduce((a, b) => b.fair * b.price < a.fair * a.price ? b : a).matchId;
  }
  return out;
}

/* ------------------------------------------------- who speaks, and what --- */

/**
 * Who writes about these picks: those with money on them, the strongest voice for and against, then whoever has most to say.
 * Everybody's vote is on the card anyway. `named` = AIs the owner asked by name (only they write).
 */
export function panel(state, check, members, { named = [], everyone = false } = {}) {
  if (everyone) return members.slice(0, ASK.everyone);
  if (named.length) return named.slice(0, ASK.panel);
  const w = weights(state), size = check.legs.length > 1 ? ASK.panel : ASK.panel - 1, chosen = [];
  const votes = key => check.legs.map(l => l.votes.find(v => v.key === key)).filter(Boolean);
  const say = (key, n) => votes(key).filter(v => n ? v.vote === n : v.vote).length * 10 + (w[key]?.weight ?? 0.5);
  const fresh = list => list.filter(k => !chosen.includes(k)), add = key => { if (key && chosen.length < size) chosen.push(key); };
  const with_ = (test, n) => fresh(members.filter(k => votes(k).some(test))).sort((a, b) => say(b, n) - say(a, n));
  // Two versions of one idea say the same thing: a new family first.
  const best = list => list.find(k => families([...chosen, k].map(key => ({ key }))) > families(chosen.map(key => ({ key })))) || list[0];
  // A first-half goal is the business of two of them.
  const early = check.legs.filter(l => l.market === 'ht_total');
  if (early.some(l => l.live)) add(members.find(k => k === 'liveGoal'));
  if (early.some(l => !l.live)) add(members.find(k => k === 'earlyGoal'));
  add(best(with_(v => v.bet))); add(best(with_(v => v.vote > 0, 1))); add(best(with_(v => v.vote < 0, -1)));
  while (chosen.length < size) { const next = best(with_(v => v.vote)); if (!next) break; add(next); }
  // Few have a view: up to three speak anyway, those who at least looked at the match first.
  const looked = [...members].sort((a, b) => Boolean(ONLY[a]) - Boolean(ONLY[b]) || (w[b]?.weight ?? 0) - (w[a]?.weight ?? 0));
  for (const k of [...(early.length ? ['earlyGoal', 'liveGoal'] : ['elo']), 'poisson', ...looked]) if (chosen.length < 3 && members.includes(k) && !chosen.includes(k)) add(k);
  return chosen;
}

const score = l => (l.state === 'done' ? 'finished ' : l.state === 'live' ? 'in play' + (l.score ? ', ' : '') : '') + (l.score || '') + (l.state === 'live' && l.clock ? ' (' + l.clock + ')' : '');

/** An AI's answer from its own views, without Groq: the legs it cares about most, at most two. `skip` = legs others already covered. */
export function sayViews(key, check, skip = []) {
  if (!check.legs.length) return 'I cannot find "' + check.unknown.join('" or "') + '" among the coming matches. Which match do you mean?';
  const mine = check.legs.map((l, i) => ({ l, i, v: l.votes.find(v => v.key === key) || { vote: 0, why: 'No view.' } }));
  const order = [...mine].sort((a, b) => (b.v.bet ? 1 : 0) - (a.v.bet ? 1 : 0) || Math.abs(b.v.vote) - Math.abs(a.v.vote) || skip.includes(a.i) - skip.includes(b.i) || a.i - b.i);
  const said = order.filter(x => x.v.vote || x.v.bet).slice(0, 2), use = said.length ? said : order.slice(0, 1);
  // The same words for every match ("I only judge who wins.") are not about one of them.
  const general = mine.every(x => x.v.why === mine[0].v.why);
  const line = ({ l, v }) => (check.legs.length > 1 && !general && !v.why.startsWith(l.team) ? l.team + ': ' : '') + (l.state !== 'soon' && l.state !== 'off' && !v.bet ? l.title + ' is ' + score(l) + '. ' : '') + v.why;
  const full = use.map(line).join(' ');
  return full.length <= ASK.maxText ? full : line(use[0]).slice(0, ASK.maxText);
}

const when = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
const chance = v => has(v) ? pct(v) : 'unknown';

/** The same check as plain facts for Groq: only what the speakers may use. */
export function checkFacts(check, speakers) {
  const count = (l, n) => l.votes?.filter(v => Math.sign(v.vote) === n).length || 0;
  return {
    asked: check.legs.map(l => ({ match: l.title, competition: l.competition, kickoffRomanianTime: when(l.kickoff), status: l.state === 'soon' ? 'not started' : l.state === 'off' ? 'postponed or cancelled' : score(l),
      pick: l.asked ? l.label + ' (the owner named the match, not a pick; this is the favourite)' : l.label, ...(l.other && { note: 'The owner asked about a special bet the AIs cannot work out; these numbers are for the winner only.' }),
      [l.quoted ? 'ownersPrice' : 'price']: l.price ? l.price.toFixed(2) : 'none yet', chanceThePriceNeeds: chance(l.need), bookmakersOwnChance: chance(l.fair), ...(l.market === 'ht_total' ? { chanceByTheGoalsExpected: chance(l.half), goalsExpectedInTheWholeMatch: has(l.goals) ? l.goals.toFixed(1) : 'unknown', ...(l.live && { minute: l.live.minute, shotsOnTarget: l.live.onTarget }), ...(l.halfScore && { scoreAtHalfTime: l.halfScore }) } : { eloChance: chance(l.elo) }), ...(has(l.poisson) && { poissonChance: chance(l.poisson) }),
      votesInTheRoom: { for: count(l, 1), against: count(l, -1), noView: count(l, 0) }, ...(l.form?.some(Boolean) && { lastGames: { [l.title.split(' vs ')[0]]: l.form[0] || 'unknown', [l.title.split(' vs ')[1]]: l.form[1] || 'unknown' } }),
      ...(l.scouts?.length && { scouts: l.scouts }) })),
    ...(check.odds && { wholeTicket: { odds: check.odds.toFixed(2), chanceItNeeds: chance(check.need), bookmakersChance: chance(check.fair), eloChance: chance(check.elo) } }),
    ...(check.weak && { mostLikelyToFail: check.legs.find(l => l.matchId === check.weak).team }), ...(check.dear && { worstPrice: check.legs.find(l => l.matchId === check.dear).team }),
    views: Object.fromEntries(speakers.map(k => [k, check.legs.map(l => { const v = l.votes?.find(x => x.key === k); return v ? { pick: l.label, vote: v.vote > 0 ? 'for' : v.vote < 0 ? 'against' : 'no view', reason: v.why, ...(v.bet && { hasABetOnIt: true }) } : null; }).filter(Boolean)])),
    ...(check.unknown?.length && { notFound: check.unknown }),
  };
}

/** The next matches with prices, for questions like "what is on tonight?". */
export function comingMatches(matches, now, most = 8) {
  return matches.filter(m => !begun(m, now) && Date.parse(m.commence_time) < now + 1.5 * DAY).map(m => ({ m, o: ['home', 'draw', 'away'].map(side => mainPrice(quotesOf(m, now, { market: 'h2h', side }))) }))
    .filter(x => x.o.every(Boolean)).slice(0, most).map(({ m, o }) => ({ match: m.home_team + ' vs ' + m.away_team, competition: m.sport_title, kickoffRomanianTime: when(m.commence_time), pricesHomeDrawAway: o.map(p => p.toFixed(2)).join(' / ') }));
}

/** True when every percentage and every decimal number in a line also stands in the facts (Groq must not make up numbers). */
export function truthful(line, factsText) {
  const known = new Set((factsText.match(/\d+(?:[.,]\d+)?/g) || []).map(num));
  return (line.match(/\d+(?:[.,]\d+)?\s?%|\d+[.,]\d+/g) || []).every(t => known.has(num(t.replace(/\s?%/, ''))));
}

