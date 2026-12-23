// The AI council: once a week every AI gives its view on the week's favourites
// and prices, votes are weighted by each AI's live record, and the council agrees
// on its best bets of the week plus one joint ticket from its own hidden wallet.
// Council tickets (source 'council') are settled like any ticket but never shown
// on the normal dashboard: they are published only in council.enc.json, encrypted
// with the separate COUNCIL_CODE (see server/pages/run-once.js).
import { AIS, AI_GROUPS, COUNCIL_KEYS } from '../src/services/aiCatalog.js';
import { slipMatchAllowed } from '../src/services/eligibleCompetition.js';
import { availableFunds } from '../src/services/practice.js';
import { predict } from './ai/ratings.js';
import { rebornForm, rebornMatchAllowed, rebornTable } from './ai/reborn.js';
import { findFixture } from './ai/tester.js';
import { STRICT, factCheck } from './truth.js';
// groq.js reads the server config (Node only); loaded when needed so the browser can import this file (the conclave uses weights).

const HOUR = 3600000, DAY = 24 * HOUR;

export const COUNCIL = {
  deposit: 20000,          // 200 RON, its own hidden wallet
  days: 7,                 // fixtures in the next 7 days
  minPrice: 1.25, maxPrice: 3.20,
  minFor: 3,               // backers from at least three different families (two AIs of one family are one voice)
  bestBets: 6,
  version: 9,              // a meeting held under older rules is held again; tickets already under way stay (9: every pick looked at is kept for the page)
  review: 8,               // carried picks the chair (Groq) reviews; it may strike some before the best bets and the ticket
  ticket: { stake: 60, minLegs: 2, maxLegs: 4, minOdds: 2.00, maxOdds: 3.20, target: 2.50, stakes: [20, 100] },
  bomb: { stake: 10, minLegs: 3, maxLegs: 5, minOdds: 5.00, maxOdds: 15.0, target: 8.00, stakes: [5, 20] },   // the week's long shot
};

/** Monday 00:00 UTC of the week `now` falls in, as YYYY-MM-DD. */
export function weekOf(now) {
  const d = new Date(now); d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * What the long tests said about each AI before any live bet (backtests and the
 * 14-season simulator): 1 = no better or worse than the market, more = earned trust.
 */
export const EVIDENCE = {
  sharpSingles: 1.3, skeptic: 1.2, price: 1.1, favSingles: 1.0, reborn: 1.0, rebornScaled: 1.0, tester: 1.0,
  favorites: 0.8, unhinged: 0.8, rebornPlus: 0.8, slipsScaled: 0.6, slips: 0.5, elo: 0.5, poisson: 0.5,
};
export const MUTE = { minSettled: 8, roi: -0.25, wallet: 0.30 };

/**
 * Each AI's right to speak. An AI that has lost a quarter of what it staked over
 * 8+ settled tickets, or kept less than 30% of its money, loses its vote.
 * Everyone else: long-test evidence x live record (return on stakes, shrunk
 * towards zero while there are few tickets), divided by the square root of the
 * number of voting AIs in its family, so five versions of one idea cannot outvote the rest.
 */
export function weights(state) {
  const out = {};
  for (const key of COUNCIL_KEYS) {
    const wallet = state.ais?.[key] || {};
    const season = wallet.season || 1;
    const mine = (state.tickets || []).filter(t => t.source === 'ai' && t.strategy === key && (t.season || 1) === season);
    const done = mine.filter(t => ['won', 'lost', 'void'].includes(t.status));
    const decided = done.filter(t => t.status !== 'void');
    const staked = done.reduce((s, t) => s + t.stake, 0);
    const back = done.reduce((s, t) => s + (t.status === 'won' ? t.potentialReturn : t.status === 'void' ? t.stake : 0), 0);
    const roi = staked ? back / staked - 1 : 0;
    const winRate = decided.length ? decided.filter(t => t.status === 'won').length / decided.length : null;
    const deposit = (wallet.deposit || 20000) / 100;
    const open = mine.filter(t => t.status === 'pending').reduce((s, t) => s + t.stake, 0);
    const balance = deposit + back - staked - open;
    let muted = null;
    if (done.length >= MUTE.minSettled && roi <= MUTE.roi) muted = 'lost ' + Math.round(-roi * 100) + '% of what it staked over ' + done.length + ' tickets';
    else if (wallet.deposit && balance < deposit * MUTE.wallet) muted = 'has only ' + Math.round(balance) + ' of its ' + Math.round(deposit) + ' RON left';
    const live = Math.min(1.8, Math.max(0.3, 1 + 1.5 * roi * done.length / (done.length + 15)));
    out[key] = { weight: muted ? 0 : (EVIDENCE[key] ?? 1) * live, roi, winRate, settled: done.length, muted };
  }
  for (const group of AI_GROUPS) {
    const voting = group.ais.filter(k => out[k] && !out[k].muted).length || 1;
    for (const k of group.ais) if (out[k]) out[k].weight = Math.round(out[k].weight / Math.sqrt(voting) * 100) / 100;
  }
  return out;
}

/** Champions, Europa and Conference League. */
export const EURO_CUPS = new Set(['775', '776', '20296']);
const FAMILY = Object.fromEntries(AI_GROUPS.flatMap(g => g.ais.map(k => [k, g.key])));

/** How many different families the given voices come from: AIs of one family follow one idea, so they count once. */
export function families(voices) {
  return new Set(voices.map(o => FAMILY[o.key] || o.key)).size;
}

/**
 * Enough backers to carry a pick: voices from `usual` (three) different families.
 * Exam on 14 old seasons (one meeting a week): 3 families instead of 3 AIs + tickets built for the best chance
 * won 49% of tickets vs 41% (practice 2012-22) and 46% vs 44% (check 2022-26), at the same expected value.
 * In the European cups most AIs cannot judge (one bookmaker in the feed, teams the models barely know,
 * leagues outside their rules), so two families are enough there, but only with extra care: not one voice
 * against, the council's own chance at least 3% better than the price needs, and no scout warning against it.
 */
export const CUP_CARE = { minFor: 2, minValue: 0.03 };
export function enoughBackers(match, backers, usual, { against = [], value = 0, warnings = [] } = {}) {
  if (families(backers) >= usual) return true;
  return fewVoices(match, backers, usual) && !against.length && value >= CUP_CARE.minValue && !warnings.length;
}
/** A European cup pick that rests on fewer families than usual (the chair is told to look harder). */
export function fewVoices(match, backers, usual) {
  const n = families(backers);
  return EURO_CUPS.has(String(match.league)) && n >= CUP_CARE.minFor && n < usual;
}

const pct = v => Math.round(v * 100) + '%';
const sideName = (m, side) => side === 'home' ? m.home_team : m.away_team;

/**
 * One AI's view of one pick: { vote: 1 (for), -1 (against) or 0 (no view), why }.
 * Built from the same numbers each AI uses for its own bets.
 */
export function opinion(key, c, ctx) {
  const { match, side, price, fair, prices } = c;
  const team = sideName(match, side);
  const model = ctx.model(match);
  const books = prices.length;
  const best = Math.max(...prices), average = prices.reduce((s, p) => s + p, 0) / books;
  switch (key) {
    case 'favorites': case 'favSingles':
      if (fair >= 0.6 && price >= 1.2 && price <= 1.8) return { vote: 1, why: 'The market gives ' + team + ' ' + pct(fair) + ' at ' + price.toFixed(2) + '. That is my kind of favourite.' };
      return fair < 0.5 ? { vote: -1, why: pct(fair) + ' is not a favourite. I pass.' } : { vote: 0, why: 'Close, but outside my 1.20–1.80 range.' };
    case 'price': case 'sharpSingles': case 'skeptic': case 'unhinged': {
      if (books < 2) return { vote: 0, why: 'I only see one bookmaker here, so I cannot tell if the price is good.' };
      const edge = best * fair - 1;
      if (edge >= 0.01) return { vote: 1, why: 'Best price ' + best.toFixed(2) + ' against an average of ' + average.toFixed(2) + ': about ' + (edge * 100).toFixed(1) + '% better than fair.' };
      return { vote: key === 'skeptic' ? -1 : 0, why: key === 'skeptic' ? 'No bookmaker pays more than fair. As usual, I am not convinced.' : 'The price is fair at best. No edge for me.' };
    }
    case 'elo': case 'poisson': {
      const p = key === 'elo' ? model?.elo?.[side] : model?.poisson?.[side];
      if (!Number.isFinite(p)) return { vote: 0, why: 'I do not know these teams well enough.' };
      if (p >= fair + 0.02) return { vote: 1, p, why: 'I make it ' + pct(p) + ', the market ' + pct(fair) + '. I back it.' };
      if (p <= fair - 0.05) return { vote: -1, p, why: 'I only make it ' + pct(p) + ' against the market’s ' + pct(fair) + '. Overrated.' };
      return { vote: 0, p, why: 'I make it ' + pct(p) + ', about what the market says.' };
    }
    case 'slips': case 'slipsScaled':
      if (!slipMatchAllowed(match, id => ctx.models?.homeLeague?.get(id))) return { vote: 0, why: 'Not one of my leagues or teams.' };
      if (price < 1.3) return { vote: -1, why: price.toFixed(2) + ' is too short for a slip. I want 1.30 or more per match.' };
      return fair >= 0.5 ? { vote: 1, why: 'Top league, ' + price.toFixed(2) + ', ' + pct(fair) + ' by the market. Goes on a slip.' } : { vote: 0, why: 'Too risky for a slip.' };
    case 'reborn': case 'rebornScaled': case 'rebornPlus': {
      if (!rebornMatchAllowed(match, id => ctx.models?.homeLeague?.get(id))) return { vote: 0, why: 'Not one of my leagues or teams.' };
      if (price < 1.18 || price > (key === 'rebornPlus' ? 2.6 : 1.75)) return { vote: 0, why: 'The price is outside my range.' };
      const seen = id => (ctx.models?.records?.get(id)?.last || []).filter(g => ctx.now - g.date <= 100 * DAY).length;
      if (seen(match.homeId) < 5 || seen(match.awayId) < 5) return { vote: 0, why: 'I have not seen enough recent games of these teams.' };
      const form = rebornForm(ctx.models?.records, match, side, ctx.now);
      if (!form) return { vote: -1, why: team + ' is not in the form I want: fewer than 3 wins in 5, or the opponent has more points.' };
      if (!rebornTable(ctx.standings, match, side)) return { vote: -1, why: team + ' is below the opponent in the table. No.' };
      return { vote: 1, why: team + ' won ' + form.me.won + ' of the last 5 (' + form.me.points + ' points against ' + form.them.points + '). Fits my rules.' };
    }
    case 'tester': {
      const tip = (ctx.tips?.tips || []).find(t => findFixture(t, [match], Date.parse(ctx.tips.from)));
      if (!tip) return { vote: 0, why: 'My tipster did not pick this one.' };
      const same = (tip.pick === '1' || tip.pick === 'ht1') === (side === 'home');
      return same ? { vote: 1, why: 'My tipster has this one: "' + tip.text + '".' } : { vote: -1, why: 'My tipster backs the other side.' };
    }
    default: return { vote: 0, why: 'No view.' };
  }
}

/** The home or away wins in the next `days` worth discussing, with the market chance and every bookmaker price. */
export function candidates(matches, { now, readOptions }, rule = { from: now + HOUR, to: now + COUNCIL.days * DAY, minPrice: COUNCIL.minPrice, maxPrice: COUNCIL.maxPrice }) {
  const out = [];
  for (const match of matches) {
    const kickoff = Date.parse(match.commence_time);
    if (match.archived || !(kickoff > rule.from && kickoff <= rule.to)) continue;
    if (match.statusName && match.statusName !== 'STATUS_SCHEDULED') continue;
    const options = readOptions(match, now, { includeExtra: true }).filter(o => o.market === 'h2h' && o.side !== 'draw');
    for (const side of ['home', 'away']) {
      const mine = options.filter(o => o.side === side);
      if (!mine.length) continue;
      const main = mine.filter(o => !/exchange/i.test(o.bookmaker)).sort((a, b) => b.price - a.price)[0] || mine[0];
      const fair = mine.reduce((s, o) => s + o.fair, 0) / mine.length;
      if (main.price < rule.minPrice || main.price > rule.maxPrice) continue;
      out.push({ match, side, price: main.price, bookmaker: main.bookmaker, fair, prices: mine.map(o => o.price) });
    }
  }
  return out;
}

const product = list => list.reduce((p, c) => p * c.price, 1);

/** How bold each AI is with money when it votes on a stake (1 = neutral). */
const TEMPER = { favorites: 0.85, favSingles: 0.85, skeptic: 0.6, sharpSingles: 0.9, price: 1, elo: 1, poisson: 1,
  slips: 1.25, slipsScaled: 1.1, reborn: 1.15, rebornScaled: 1, rebornPlus: 1.2, unhinged: 1.4, tester: 1.1 };

/**
 * The AIs vote on how much to stake. Every AI with a view on at least one leg works out
 * the bet's chance its own way (its own number when it has one, the council's chance on
 * legs it backs, a bit under the market on legs it opposes, the market elsewhere), turns
 * the return it expects into a stake inside [min, max] (0.75 back per RON or less = min,
 * 1.15 or more = max, times its temperament), and the stake is the weighted middle vote.
 * legs: [{ opinions: [{ key, weight, vote, p? }], fair, chance }]
 */
export function stakeVote(legs, odds, [min, max], { step = 1 } = {}) {
  const keys = new Set(legs.flatMap(l => l.opinions.filter(o => o.vote !== 0 && o.weight > 0).map(o => o.key)));
  const votes = [];
  for (const key of keys) {
    let p = 1, weight = 0;
    for (const l of legs) {
      const o = l.opinions.find(x => x.key === key);
      if (o && o.vote !== 0) { weight = Math.max(weight, o.weight); p *= o.p ?? (o.vote > 0 ? l.chance : l.fair * 0.9); } else p *= l.fair;
    }
    const bold = Math.min(1, Math.max(0, (p * odds - 0.75) / 0.4 * (TEMPER[key] ?? 1)));
    votes.push({ key, weight, stake: Math.round((min + (max - min) * bold) / step) * step });
  }
  if (!votes.length) return { stake: Math.round((min + max) / 2 / step) * step, votes };
  const sorted = [...votes].sort((a, b) => a.stake - b.stake), half = sorted.reduce((s, v) => s + v.weight, 0) / 2;
  let run = 0, stake = sorted.at(-1).stake;
  for (const v of sorted) { run += v.weight; if (run >= half) { stake = v.stake; break; } }
  return { stake, votes: votes.sort((a, b) => b.weight - a.weight).map(v => ({ key: v.key, stake: v.stake })) };
}

const LEG_COST = 0.03;
export function jointTicket(picks, rule = COUNCIL.ticket, not = null) {
  const top = picks.slice(0, 8);
  let best = null, bestScore = -Infinity;
  const extend = (legs, start) => {
    const odds = product(legs);
    if (odds > rule.maxOdds) return;
    if (legs.length >= rule.minLegs && odds >= rule.minOdds && !(not && legs.length === not.length && legs.every(l => not.some(n => n.match.id === l.match.id)))) {
      // The best expected return by the council's own chances; each extra leg adds the bookmaker's margin again.
      const score = Math.log(legs.reduce((p, c) => p * c.chance, 1) * odds) - LEG_COST * (legs.length - rule.minLegs);
      if (score > bestScore) { best = legs; bestScore = score; }
    }
    if (legs.length === rule.maxLegs) return;
    for (let i = start; i < top.length; i++) if (!legs.some(l => l.match.id === top[i].match.id)) extend([...legs, top[i]], i + 1);
  };
  extend([], 0);
  return best;
}

/**
 * Holds this week's council meeting if it has not happened yet (or happened under
 * older rules and none of its matches has started: then it is held again and its
 * ticket withdrawn). Returns the new council tickets, already added to state.tickets.
 * ctx: { now, matches (next days), models, standings, tips, readOptions }
 */
/** Elo and Poisson home/away chances for the opinions. */
export function modelView(models) {
  return match => {
    const p = predict(models, match);
    if (!p) return null;
    let poisson = null;
    if (p.poisson) { const m = p.poisson.matrix; let home = 0, away = 0; m.forEach((row, i) => row.forEach((v, j) => { if (i > j) home += v; else if (j > i) away += v; })); poisson = { home, away }; }
    return { elo: p.elo, poisson };
  };
}

export async function holdCouncil(state, ctx) {
  const week = weekOf(ctx.now);
  state.council ||= { deposit: COUNCIL.deposit, meetings: [] };
  if (!ctx.models) return [];
  const old = state.council.meetings.find(m => m.week === week);
  let kept = [];
  if (old) {
    if ((old.version || 1) >= COUNCIL.version) return [];
    // A ticket with a match already kicked off stays as it is; the others are withdrawn and the meeting is held again.
    const mine = state.tickets.filter(t => old.tickets.includes(t.id));
    kept = mine.filter(t => t.status !== 'pending' || t.selections.some(l => Date.parse(l.matchDate) <= ctx.now));
    if (mine.length && kept.length === mine.length) { old.version = COUNCIL.version; return []; }
    state.tickets = state.tickets.filter(t => !old.tickets.includes(t.id) || kept.includes(t));
    state.council.meetings = state.council.meetings.filter(m => m !== old);
  }
  const keptTiers = new Set(kept.map(t => t.tier || 'main')), keptMatches = new Set(kept.flatMap(t => t.selections.map(l => l.matchId)));
  const votes = weights(state);
  const model = match => {
    const p = predict(ctx.models, match);
    if (!p) return null;
    let poisson = null;
    if (p.poisson) { const m = p.poisson.matrix; let home = 0, away = 0; m.forEach((row, i) => row.forEach((v, j) => { if (i > j) home += v; else if (j > i) away += v; })); poisson = { home, away }; }
    return { elo: p.elo, poisson };
  };
  const view = { ...ctx, model };
  const speakers = COUNCIL_KEYS.filter(k => !votes[k].muted);
  const debated = [];
  let quiet = 0;
  for (const c of candidates(ctx.matches, ctx)) {
    const opinions = speakers.map(key => ({ key, weight: votes[key].weight, ...opinion(key, c, view) }));
    const backers = opinions.filter(o => o.vote > 0), against = opinions.filter(o => o.vote < 0);
    if (backers.length < 2) { quiet++; continue; }
    const yes = backers.reduce((s, o) => s + o.weight, 0), no = against.reduce((s, o) => s + o.weight, 0);
    // The council's own chance: every voice with a view, by weight, using its own number when it has one.
    const voices = opinions.filter(o => o.vote !== 0 && o.weight > 0);
    const total = voices.reduce((s, o) => s + o.weight, 0);
    const chance = total ? voices.reduce((s, o) => s + o.weight * (o.p ?? c.fair), 0) / total : c.fair;
    const value = chance * c.price - 1;
    const carried = enoughBackers(c.match, backers, COUNCIL.minFor, { against, value }) && yes >= 2 * no && value > -0.05;
    debated.push({ ...c, opinions, yes, no, chance, value, carried, families: families(backers), score: (yes - no) / 3 + chance + 2 * value });
  }
  // Best first, one pick per match.
  const seen = new Set();
  const ranked = debated.sort((a, b) => b.score - a.score);
  const carried = ranked.filter(c => c.carried && !seen.has(c.match.id) && seen.add(c.match.id)).slice(0, COUNCIL.review);
  // The closest calls that did not get through, so the minutes show real arguments.
  const rejected = ranked.filter(c => !c.carried && !seen.has(c.match.id) && c.no > 0).slice(0, 2);
  // The chair (Groq, when there is a key) reads the carried picks and may strike some.
  const chair = carried.length ? await chairReview(carried, rejected, ctx) : null;
  const struck = new Map((chair?.strike || []).map(s => [carried[s.n - 1], s.reason]));
  const picks = carried.filter(c => !struck.has(c)).slice(0, COUNCIL.bestBets);
  const meeting = {
    week, version: COUNCIL.version, heldAt: new Date(ctx.now).toISOString(),
    members: Object.entries(votes).map(([key, v]) => ({ key, name: AIS[key].name, ...v })),
    discussedCount: debated.length,
    picks: picks.map((c, i) => ({ rank: i + 1, matchId: c.match.id, title: c.match.home_team + ' vs ' + c.match.away_team, competition: c.match.sport_title,
      kickoff: c.match.commence_time, selection: sideName(c.match, c.side), side: c.side, price: c.price, bookmaker: c.bookmaker,
      chance: c.fair, councilChance: c.chance, yes: round(c.yes), no: round(c.no),
      opinions: c.opinions.filter(o => o.vote !== 0).map(o => ({ key: o.key, vote: o.vote, why: o.why })) })),
    // The closest calls that failed, with their votes (the weekly film shows one).
    rejected: rejected.map(c => ({ matchId: c.match.id, title: c.match.home_team + ' vs ' + c.match.away_team, competition: c.match.sport_title,
      kickoff: c.match.commence_time, selection: sideName(c.match, c.side), side: c.side, price: c.price, yes: round(c.yes), no: round(c.no),
      opinions: c.opinions.filter(o => o.vote !== 0).map(o => ({ key: o.key, vote: o.vote, why: o.why })) })),
    transcript: [...transcript(picks, rejected, votes), ...chairLines(chair, struck)],
    chair: chair ? 'groq' : 'rules',
    struck: [...struck].map(([c, reason]) => ({ matchId: c.match.id, title: c.match.home_team + ' vs ' + c.match.away_team, competition: c.match.sport_title,
      kickoff: c.match.commence_time, selection: sideName(c.match, c.side), side: c.side, price: c.price, yes: round(c.yes), no: round(c.no), reason })),
    chairSummary: chair?.summary || null,
    looked: lookedAt(ranked, picks, struck, carried), quiet,
    tickets: [],
  };
  const tickets = [];
  const pool = picks.filter(c => !keptMatches.has(c.match.id)).map(c => ({ ...c, market: c.fair, fair: c.chance }));
  const wallet = () => availableFunds({ deposit: state.council.deposit, tickets: [...state.tickets, ...tickets].filter(t => t.source === 'council') });
  let mainLegs = null;
  for (const tier of ['main', 'bomb']) {
    if (keptTiers.has(tier)) continue;
    const rule = tier === 'main' ? COUNCIL.ticket : COUNCIL.bomb;
    const legs = jointTicket(tier === 'main' ? pool : carried.filter(c => !struck.has(c) && !keptMatches.has(c.match.id)).map(c => ({ ...c, market: c.fair, fair: c.chance })), rule, mainLegs);
    if (!legs) continue;
    if (tier === 'main') mainLegs = legs;
    const odds = Number(product(legs).toFixed(2)), chance = legs.reduce((p, c) => p * c.chance, 1);
    const vote = stakeVote(legs.map(c => ({ opinions: c.opinions, fair: c.market ?? c.fair, chance: c.chance })), odds, rule.stakes);
    if (wallet() < vote.stake * 100) continue;
    tickets.push({ id: crypto.randomUUID(), autoRun: true, source: 'council', strategy: 'council', tier, councilWeek: week, currency: 'RON',
      status: 'pending', datePlaced: new Date(ctx.now).toISOString(),
      matchDate: new Date(Math.min(...legs.map(c => Date.parse(c.match.commence_time)))).toISOString(),
      stake: vote.stake, stakeVotes: vote.votes, totalOdds: odds, potentialReturn: Math.floor(vote.stake * 100 * odds) / 100,
      rationale: (tier === 'main' ? 'Council ticket' : 'Council long shot') + ' for the week of ' + week + ': ' + legs.length + ' picks at ' + odds.toFixed(2) +
        ' · about ' + pct(chance) + ' chance by the council’s own estimate · stake voted by ' + vote.votes.length + ' AIs',
      selections: legs.map(c => ({ competition: c.match.sport_title, matchId: c.match.id, matchDate: c.match.commence_time,
        teams: [c.match.home_team, c.match.away_team], matchTitle: c.match.home_team + ' vs ' + c.match.away_team,
        bookmaker: c.bookmaker, market: 'h2h', selection: sideName(c.match, c.side), side: c.side, price: c.price, openingPrice: c.price,
        marketProbability: c.market ?? c.fair, probability: c.chance,
        rationale: 'Weighted vote ' + round(c.yes) + ' for, ' + round(c.no) + ' against' })) });
  }
  meeting.tickets = [...kept.map(t => t.id), ...tickets.map(t => t.id)];
  if (old) meeting.reheld = { at: meeting.heldAt, first: old.heldAt, kept: kept.length };
  state.council.meetings.unshift(meeting);
  state.council.meetings = state.council.meetings.slice(0, 26);
  for (const m of state.council.meetings.slice(LOOKED_KEPT)) delete m.looked;    // the full list is big: only the latest weeks keep it
  state.tickets.unshift(...tickets);
  return tickets;
}

const round = v => Math.round(v * 100) / 100;
const LOOKED_KEPT = 4;

/**
 * Every pick the meeting looked at (two or more voices for it), best first, with each AI's vote and reason,
 * the numbers and what became of it, for the "Everything they looked at" list on the council page.
 */
export function lookedAt(ranked, picks, struck, carried) {
  return ranked.map(c => {
    const m = c.match, rank = picks.indexOf(c) + 1, cup = EURO_CUPS.has(String(m.league));
    let outcome, why = [];
    if (rank) outcome = 'best';
    else if (struck.has(c)) { outcome = 'struck'; why = [struck.get(c)]; }
    else if (c.carried) outcome = carried.includes(c) ? 'reserve' : 'other';
    else {
      outcome = 'failed';
      if (c.families < COUNCIL.minFor && !(cup && c.families >= CUP_CARE.minFor)) why.push('Backers from only ' + c.families + (c.families === 1 ? ' family' : ' families') + ' (needs ' + COUNCIL.minFor + (cup ? ', or 2 in a European cup' : '') + ').');
      else if (c.families < COUNCIL.minFor) why.push('European cup with ' + c.families + ' families: needs no voice against and the council chance 3% above what the price needs.');
      if (c.yes < 2 * c.no) why.push('Too much weight against: ' + round(c.yes) + ' for, ' + round(c.no) + ' against (needs twice as much for).');
      if (c.value <= -0.05) why.push('The price is too short: the council makes it ' + pct(c.chance) + ', the price needs ' + pct(1 / c.price) + '.');
      if (!why.length) why.push('Another pick on the same match did better.');
    }
    return { matchId: m.id, title: m.home_team + ' vs ' + m.away_team, competition: m.sport_title, kickoff: m.commence_time, cup,
      selection: sideName(m, c.side), side: c.side, price: c.price, bookmaker: c.bookmaker, books: c.prices.length,
      fair: round4(c.fair), chance: round4(c.chance), value: round4(c.value), yes: round(c.yes), no: round(c.no), families: c.families,
      outcome, rank: rank || null, why,
      votes: c.opinions.filter(o => o.vote !== 0).sort((a, b) => b.vote - a.vote || b.weight - a.weight)
        .map(o => ({ key: o.key, vote: o.vote, weight: round(o.weight), why: o.why, ...(Number.isFinite(o.p) ? { p: round4(o.p) } : {}) })),
      silent: c.opinions.filter(o => o.vote === 0).map(o => o.key) };
  });
}
const round4 = v => Math.round(v * 1e4) / 1e4;

/* ------------------------------------------------------ the chair (Groq) --- */

const WEEKLY = `You chair the weekly meeting of a council of betting AIs. They bet PRACTICE money only, for a hobby project; nobody bets real money on your words.
Each AI has already voted on the week's matches with its own fixed rules (its reasons are given). The picks below CARRIED the vote, best first; two close calls that failed are listed for context.
1. Write the discussion of the meeting: 6 to 12 lines. The AIs named in the votes speak in character, answer each other and argue about the picks that matter most; you (the Chair) steer and sum up. Use ONLY the facts given. Never invent injuries, news, players, quotes, history or numbers.
2. As the chair you may STRIKE carried picks that you judge too weak: the council chance barely above (or below) the chance the price needs, strong voices against, poor recent form for the backed team, or a price that only looks good because one AI is very optimistic. Strike only with a clear reason; striking nothing is fine, and so is striking everything: on a weak week no bet at all is the right call. Bookmaker prices are usually right. A pick with a "caution" field is a European cup game backed by fewer AIs than usual: judge it more strictly than the others.
The best six that are not struck become the council's best bets, and its one weekly ticket is built from them.
Reply with JSON only: {"debate":[{"who":"<an AI name from the votes, or Chair>","text":"..."}],"strike":[{"n":<number of the pick>,"reason":"one sentence"}],"summary":"two or three sentences: the chair's view of the week"}` + STRICT;

function formLine(records, id, now) {
  const games = (records?.get(id)?.last || []).filter(g => now - g.date <= 100 * DAY);
  return games.length ? games.map(g => (g.gf > g.ga ? 'W' : g.gf < g.ga ? 'L' : 'D') + ' ' + g.gf + '-' + g.ga).join(', ') : 'unknown';
}

function pickFacts(c, ctx, n) {
  const m = c.match;
  return {
    ...(n ? { n } : {}), match: m.home_team + ' vs ' + m.away_team, competition: m.sport_title, kickoffUTC: m.commence_time,
    pick: sideName(m, c.side) + ' to win', price: c.price, chanceThePriceNeeds: pct(1 / c.price), marketChanceWithoutMargin: pct(c.fair),
    councilChance: pct(c.chance), weightedVote: { for: round(c.yes), against: round(c.no) },
    votes: c.opinions.filter(o => o.vote !== 0).sort((a, b) => b.weight - a.weight).slice(0, 5)
      .map(o => ({ ai: AIS[o.key].name, vote: o.vote > 0 ? 'for' : 'against', weight: round(o.weight), reason: String(o.why).slice(0, 180) })),
    lastFiveGames: { [m.home_team]: formLine(ctx.models?.records, m.homeId, ctx.now), [m.away_team]: formLine(ctx.models?.records, m.awayId, ctx.now) },
    ...(cupCaution(m, c.opinions.filter(o => o.vote > 0), COUNCIL.minFor) || {}),
  };
}

/** The note the chairs get for a European cup pick that rests on fewer voices than usual. */
export function cupCaution(match, backers, usual) {
  return fewVoices(match, backers, usual) ? { caution: 'A European cup game, carried by voices from only ' + families(backers) + ' families because most of the council cannot judge these teams. Look harder than usual: back it only if the facts clearly support it.' } : null;
}

/** One Groq question for the whole meeting. Null without a key or when the answer is unusable (the rules then stand). */
async function chairReview(carried, rejected, ctx) {
  if (!ctx.usage) return null;
  const { askJson, groqReady } = await import('./groq.js');
  if (!groqReady()) return null;
  const known = { carried: carried.map((c, i) => pickFacts(c, ctx, i + 1)), closeCallsThatFailed: rejected.map(c => pickFacts(c, ctx)) };
  const answer = await askJson(WEEKLY, JSON.stringify(known), { usage: ctx.usage, maxTokens: 2000 });
  if (!answer || !Array.isArray(answer.debate)) return null;
  const allowed = new Set(['Chair', ...[...carried, ...rejected].flatMap(c => c.opinions.filter(o => o.vote !== 0).map(o => AIS[o.key].name))]);
  const debate = answer.debate.filter(l => l && allowed.has(l.who) && typeof l.text === 'string').slice(0, 14).map(l => ({ who: l.who, text: l.text.slice(0, 400) }));
  if (debate.length < 3) return null;
  // What the chair decides stands; words with something made up in them are left out.
  const ok = factCheck(known, { usage: ctx.usage }), summary = String(answer.summary || '').slice(0, 600);
  const seen = new Set();
  const strike = (Array.isArray(answer.strike) ? answer.strike : [])
    .filter(s => s && Number.isInteger(s.n) && s.n >= 1 && s.n <= carried.length && !seen.has(s.n) && seen.add(s.n))
    .map(s => ({ n: s.n, reason: s.reason && ok(s.reason) ? String(s.reason).slice(0, 300) : 'Too weak.' }));
  return { debate: debate.filter(l => ok(l.text)), strike, summary: ok(summary) ? summary : '' };
}

/** The chair's session, after the votes: the discussion, what it struck and its view of the week. */
function chairLines(chair, struck) {
  if (!chair) return [];
  const lines = [{ who: 'Chair', text: 'The votes are in. Now the chair reviews what carried.' }, ...chair.debate];
  for (const [c, reason] of struck) lines.push({ who: 'Chair', text: 'Struck: ' + sideName(c.match, c.side) + ' to win (' + c.match.home_team + ' vs ' + c.match.away_team + '). ' + reason });
  if (chair.summary) lines.push({ who: 'Chair', text: chair.summary });
  return lines;
}

/** How an AI answers an objection, in its own style. */
function reply(by, to, c) {
  const team = sideName(c.match, c.side);
  const kind = k => /^reborn/.test(k) ? 'form' : ['elo', 'poisson'].includes(k) ? 'model' : ['favorites', 'favSingles'].includes(k) ? 'market'
    : ['price', 'sharpSingles', 'skeptic', 'unhinged'].includes(k) ? 'price' : k === 'tester' ? 'tipster' : 'slips';
  const a = kind(by.key), b = kind(to.key), name = AIS[to.key].name;
  if (to.key === 'skeptic') return 'With respect, Skeptic, you object to nearly everything. ' + (a === 'model' ? 'My number stands.' : 'The market still gives ' + team + ' ' + pct(c.fair) + '.');
  if (a === 'market' && b === 'model') return 'One model against the whole market? The market knows more than you, ' + name + '. ' + pct(c.fair) + ' it is.';
  if (a === 'model' && b === 'form') return 'Five games are a small sample, ' + name + '. A year of results says otherwise.';
  if (a === 'form' && b === 'model') return team + ' is winning now. A rating built on last season does not see that.';
  if (a === 'model' && b === 'model') return 'Our models disagree, so the market decides. It sides with me.';
  if (a === 'tipster') return 'My tipster follows these teams every week. That is worth more than a formula.';
  if (a === 'price') return 'I only care about the price, and the price is right.';
  if (b === 'slips') return 'Odds rules are a habit, not a reason, ' + name + '.';
  return 'Noted, ' + name + '. The weighted vote is still on our side.';
}

/** The minutes of the meeting, built only from the votes and reasons above. */
function transcript(picks, rejected, votes) {
  const name = key => AIS[key].name;
  const lines = [];
  const say = (who, text) => lines.push({ who, text });
  const ranked = Object.entries(votes).filter(([, v]) => !v.muted).sort((a, b) => b[1].weight - a[1].weight);
  const muted = Object.entries(votes).filter(([, v]) => v.muted);
  say('Chair', ranked.length + ' AIs may vote this week. A vote counts by what the long tests showed and by the live record; families count equally, whatever their size. ' +
    'Strongest voice: ' + name(ranked[0][0]) + ' (' + ranked[0][1].weight.toFixed(2) + ').');
  for (const [key, v] of muted) say('Chair', name(key) + ' ' + v.muted + '. It has lost its vote and stays quiet' + (v.winRate !== null ? ' (' + pct(v.winRate) + ' of its tickets won).' : '.'));
  if (!picks.length) say('Chair', 'Nothing carried: no pick had backers from at least three families (in the European cups: two families, none against, clear value) and twice as much weight for as against.');
  const family = key => AI_GROUPS.findIndex(g => g.ais.includes(key));
  // Strongest voices first, one per family before a second voice from the same family.
  const order = list => {
    const heard = new Set(), first = [], rest = [];
    for (const o of [...list].sort((x, y) => y.weight - x.weight)) { (heard.has(family(o.key)) ? rest : first).push(o); heard.add(family(o.key)); }
    return [...first, ...rest];
  };
  const debate = (c, verdict) => {
    const team = sideName(c.match, c.side);
    const backers = order(c.opinions.filter(o => o.vote > 0)), against = order(c.opinions.filter(o => o.vote < 0));
    say('Chair', 'Next: ' + c.match.home_team + ' vs ' + c.match.away_team + '. ' + team + ' to win at ' + c.price.toFixed(2) + '.');
    if (backers[0]) say(name(backers[0].key), backers[0].why);
    // Each objection gets an answer, but never the same answer twice: another backer
    // speaks up instead, and when nobody has anything new to say the objection stands.
    const answered = new Set();
    for (const o of against.slice(0, 2)) {
      say(name(o.key), o.why);
      for (const b of backers) {
        const text = reply(b, o, c);
        if (answered.has(text)) continue;
        answered.add(text);
        say(name(b.key), text);
        break;
      }
    }
    for (const o of backers.slice(1, 3)) say(name(o.key), o.why);
    say('Chair', 'Weighted vote ' + round(c.yes) + ' for, ' + round(c.no) + ' against (' + backers.length + ' voices to ' + against.length + '). Council chance ' + pct(c.chance) +
      ', the price needs ' + pct(1 / c.price) + '. ' + verdict);
  };
  for (const c of picks) debate(c, 'Carried.');
  for (const c of rejected) debate(c, c.no * 2 > c.yes ? 'Rejected: too much weight against.' : c.value <= -0.05 ? 'Rejected: the price is too short for the chance.' : 'Rejected: not enough voices.');
  return lines;
}

/* ------------------------------------------------- the chair's updates --- */

const list = names => names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
const signed = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + ' RON';

/** The council wallet after everything settled so far (RON). */
function councilBalance(state) {
  const deposit = (state.council?.deposit || COUNCIL.deposit) / 100;
  return state.tickets.filter(t => t.source === 'council').reduce((b, t) =>
    b + (t.status === 'won' ? t.potentialReturn - t.stake : t.status === 'lost' ? -t.stake : 0), deposit);
}

/**
 * After every pass: the chair reports each finished match of a council ticket, then
 * the ticket itself, giving credit to the AIs that were right and calling out the
 * ones that were wrong. Each update is written once (leg.announced / ticket.announced).
 * Returns the new update lines.
 */
export function councilUpdates(state, now = Date.now()) {
  const added = [];
  for (const meeting of state.council?.meetings || []) {
    const picks = new Map(meeting.picks.map(p => [p.matchId, p]));
    const name = key => AIS[key]?.name || key;
    const mine = state.tickets.filter(t => t.source === 'council' && meeting.tickets.includes(t.id));
    const onMain = new Set(mine.filter(t => t.tier !== 'bomb').flatMap(t => t.selections.map(l => l.matchId)));
    for (const ticket of mine) {
      const bomb = ticket.tier === 'bomb', label = bomb ? 'long shot' : 'ticket';
      const say = text => { const line = { at: new Date(now).toISOString(), who: 'Chair', text }; (meeting.updates ||= []).push(line); added.push(line); };
      for (const leg of ticket.selections) {
        if (leg.announced || !leg.result) continue;
        leg.announced = true;
        if (bomb && onMain.has(leg.matchId)) continue;     // already told with the main ticket
        const [h, a] = leg.result.split('–').map(Number);
        const won = leg.side === 'home' ? h > a : a > h;
        const pick = picks.get(leg.matchId);
        const backers = (pick?.opinions || []).filter(o => o.vote > 0).map(o => name(o.key));
        const doubters = (pick?.opinions || []).filter(o => o.vote < 0).map(o => name(o.key));
        const left = ticket.selections.filter(l => !l.announced).length;
        const score = leg.teams[0] + ' ' + leg.result + ' ' + leg.teams[1];
        say(won
          ? 'Full time: ' + score + '. ' + leg.selection + ' came through, as ' + backers.length + ' of us said. ' +
            (doubters.length ? list(doubters) + (doubters.length > 1 ? ' doubted' : ' doubted') + ' it. Noted. ' : '') + (left ? left + ' to go' + (bomb ? ' on the long shot.' : '.') : 'That completes the ' + label + '.')
          : 'Full time: ' + score + '. ' + leg.selection + ' let us down, and the ' + label + ' goes with it.' +
            (doubters.length ? ' Credit to ' + list(doubters) + ', who argued against it.' : ' Nobody saw that coming.'));
      }
      if (ticket.announced || ticket.status === 'pending') continue;
      ticket.announced = true;
      const balance = councilBalance(state);
      const right = new Map(), wrong = new Map();
      for (const leg of ticket.selections) {
        if (!leg.result) continue;
        const [h, a] = leg.result.split('–').map(Number);
        const won = leg.side === 'home' ? h > a : a > h;
        for (const o of picks.get(leg.matchId)?.opinions || []) {
          const map = (o.vote > 0) === won ? right : wrong;
          map.set(o.key, (map.get(o.key) || 0) + 1);
        }
      }
      const best = [...right.entries()].filter(([k]) => !wrong.has(k)).sort((x, y) => y[1] - x[1]).map(([k]) => name(k)).slice(0, 3);
      const worst = [...wrong.keys()].map(name).slice(0, 3);
      if (ticket.status === 'won') say((bomb ? 'The long shot WON: ' : 'The council’s ticket WON: ') + ticket.stake + ' RON at ' + ticket.totalOdds.toFixed(2) + ' pays ' + ticket.potentialReturn.toFixed(2) +
        ' RON, ' + signed(ticket.potentialReturn - ticket.stake) + '. Well done, team.' + (best.length ? ' Special credit to ' + list(best) + ', right on every pick.' : '') +
        (worst.length ? ' ' + list(worst) + ': you argued the other way. The results disagree.' : '') + ' Council wallet: ' + balance.toFixed(2) + ' RON.');
      else if (ticket.status === 'lost') say('This week’s ' + label + ' is lost: ' + signed(-ticket.stake) + '.' + (worst.length ? ' ' + list(worst) + ', that one is on you.' : '') +
        (best.length ? ' ' + list(best) + ' read it right.' : '') + ' Council wallet: ' + balance.toFixed(2) + ' RON.' + (bomb ? '' : ' We go again on Monday.'));
      else say('A match on this week’s ' + label + ' was called off, so the stake comes back. Council wallet: ' + balance.toFixed(2) + ' RON.');
    }
  }
  return added;
}
