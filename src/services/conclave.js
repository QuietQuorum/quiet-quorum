// The conclave: a hidden page where the council sits on ONE match of your choice.
// Every AI says whether it picked the match, and if not, the rule that kept it out;
// then each one votes on the home win, the draw and the away win, in its own voice.
// Built in the browser from what the dashboard already has (prices, model numbers,
// form facts, tables, tickets). The reasons follow each AI's main rules; the engine
// has a few more limits (wallet, open tickets, ticket size) that are not repeated here.
import { AIS, COUNCIL_KEYS } from './aiCatalog.js';
import { slipMatchAllowed } from './eligibleCompetition.js';
import { readOptions } from '../../server/ai/strategies.js';
import { weights } from '../../server/council.js';
import { REBORN, PLUS, rebornMatchAllowed, rebornTable } from '../../server/ai/reborn.js';

const pct = v => (v < 0.1 ? (v * 100).toFixed(1) : Math.round(v * 100)) + '%';
const odds = v => Number(v).toFixed(2);
const SIDES = ['home', 'draw', 'away'];

/** Finds an upcoming match from what was typed ("roma bologna", "Bologna vs AS Roma"). */
export function findMatch(text, matches, now = Date.now()) {
  const words = String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 2 && w !== 'vs');
  if (!words.length) return null;
  const tokens = name => String(name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 2);
  const hits = name => tokens(name).some(t => words.some(w => t.startsWith(w) || w.startsWith(t)));
  const live = matches.filter(m => Date.parse(m.commence_time) > now - 3 * 3600000).sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time));
  return live.find(m => hits(m.home_team) && hits(m.away_team)) || (() => {
    const one = live.filter(m => hits(m.home_team) || hits(m.away_team));
    return one.length === 1 ? one[0] : null;
  })();
}

/** The market per outcome (best price, chance without margin, number of bookmakers). */
function market(match, now) {
  const options = readOptions(match, now, { includeExtra: true }).filter(o => o.market === 'h2h');
  const out = {};
  for (const side of SIDES) {
    const mine = options.filter(o => o.side === side);
    if (!mine.length) continue;
    const best = mine.filter(o => !/exchange/i.test(o.bookmaker)).sort((a, b) => b.price - a.price)[0] || mine[0];
    out[side] = { side, price: best.price, bookmaker: best.bookmaker, fair: mine.reduce((s, o) => s + o.fair, 0) / mine.length,
      prices: mine.map(o => o.price), margin: mine[0].margin, books: mine.map(o => o.bookmaker) };
  }
  return out;
}

function formOf(facts, side) {
  const f = facts?.[side];
  const them = facts?.[side === 'home' ? 'away' : 'home'];
  if (!f || !them) return { ok: null, why: 'I have no recent games of these teams.' };
  if (f.last.n < 5 || them.last.n < 5 || f.venue.n < 3) return { ok: null, why: 'I have not seen enough recent games of these teams.' };
  if (f.last.won < 3) return { ok: false, why: 'only ' + f.last.won + ' wins in the last 5. I want 3.' };
  if (f.last.diff <= 0) return { ok: false, why: 'a goal difference of ' + f.last.diff + ' in the last 5. I want it positive.' };
  if (f.last.points <= them.last.points) return { ok: false, why: f.last.points + ' points in the last 5 against ' + them.last.points + ' for the opponent. Not enough.' };
  if (f.venue.points < 0.6 * 3 * f.venue.n) return { ok: false, why: 'only ' + f.venue.points + ' of ' + 3 * f.venue.n + ' points in its last ' + (side === 'home' ? 'home' : 'away') + ' games.' };
  return { ok: true, why: f.last.won + ' wins in the last 5, ' + f.last.points + ' points against ' + them.last.points + '.' };
}

/** Why an AI did not pick the match: the first main rule it fails, in its own words. */
function whyNot(key, c) {
  const { match, mk, model, insight, standings } = c;
  const team = side => side === 'home' ? match.home_team : match.away_team;
  const books = Math.max(0, ...Object.values(mk).map(o => o.prices.length));
  const teamLeague = id => insight?.facts?.homeLeague?.[id === match.homeId ? 0 : 1] || undefined;
  const sides = ['home', 'away'].filter(s => mk[s]);
  const fav = sides.sort((a, b) => mk[b].fair - mk[a].fair)[0];
  if (!mk.home) return 'There are no prices for this match in my feed.';
  if (match.resumed) return 'This game was abandoned and will be finished later. Bookmakers do not offer it.';
  switch (key) {
    case 'favorites': case 'favSingles': {
      const o = mk[fav];
      if (o.fair >= 0.6 && o.price >= 1.2 && o.price <= 1.8) return team(fav) + ' fits my rules (' + pct(o.fair) + ' at ' + odds(o.price) + '). Other favourites simply ranked higher.';
      return 'The favourite is ' + team(fav) + ' at ' + odds(o.price) + ', ' + pct(o.fair) + ' by the market. I want at least 60% and odds 1.20–1.80.';
    }
    case 'price': case 'sharpSingles': case 'skeptic': case 'unhinged':
      if (books < 2) return 'I only bet when I can compare bookmakers, and this match has one price (' + mk.home.books[0] + '). My extra prices cover the Premier League and LaLiga.';
      if ((key === 'skeptic' || key === 'unhinged') && books < 5) return 'I need at least five bookmakers and Pinnacle. This match has ' + books + '.';
      return 'No bookmaker pays enough more than the fair price here.';
    case 'elo': case 'poisson': {
      const p = model?.[key];
      if (!p) return 'I do not know these teams well enough.';
      let best = null;
      for (const s of SIDES) {
        if (!mk[s]) continue;
        const gap = Math.abs(p[s] - mk[s].fair), edge = ((p[s] + mk[s].fair) / 2) * mk[s].price - 1;
        if (!best || edge > best.edge) best = { s, edge, gap };
      }
      const label = best.s === 'draw' ? 'the draw' : team(best.s);
      if (best.gap > 0.10) return 'My number for ' + label + ' is more than 10 points away from the market, and when we disagree that much I stay out.';
      return 'My best angle is ' + label + ' at ' + (best.edge * 100).toFixed(1) + '% value. I want 2.5% or more.';
    }
    case 'slips': case 'slipsScaled':
      if (!slipMatchAllowed(match, teamLeague)) return 'Not one of my leagues or teams (Serie A only with Inter or Como; no Dortmund, no PSV).';
      return 'It is allowed, but at ' + odds(mk[fav].price) + ' it did not fit a slip at the right total odds.';
    case 'reborn': case 'rebornScaled': case 'rebornPlus': {
      if (!rebornMatchAllowed(match, teamLeague)) return 'Not one of my leagues or teams.';
      const plus = key === 'rebornPlus';
      for (const s of ['home', 'away']) {
        const o = mk[s];
        let price = o.price;
        if (plus && s === 'away' && o.price > REBORN.maxPrice && o.price <= PLUS.awayMax && mk.draw) price = 1 / (1 / mk.draw.price + 1 / o.price);
        if (price < REBORN.minPrice || price > REBORN.maxPrice) continue;
        const form = formOf(insight?.facts, s);
        if (!form.ok) return team(s) + (plus && price !== o.price ? ' or draw' : '') + ' is in my price range at ' + odds(price) + '. ' + (form.ok === null ? form.why : 'But ' + team(s) + ' has ' + form.why);
        if (!rebornTable(standings, match, s)) return team(s) + ' has the form, but it is below the opponent in the table.';
        return team(s) + ' passes my rules. It may have lost out to other matches, or the ticket was full.';
      }
      return 'Neither win is priced ' + REBORN.minPrice + '–' + REBORN.maxPrice + (plus ? ', and no away X2 fits either.' : '.') + ' Here: ' + odds(mk.home.price) + ' and ' + odds(mk.away.price) + '.';
    }
    case 'tester': return 'My tipster did not tip this match.';
    default: return 'No rule of mine covers it.';
  }
}

/** One AI's vote on one outcome: { vote: 1, -1 or 0, why, p? }. */
function vote(key, side, c) {
  const { match, mk, model, insight, standings, tip } = c;
  const o = mk[side];
  const name = side === 'draw' ? 'a draw' : side === 'home' ? match.home_team : match.away_team;
  const books = o.prices.length, best = Math.max(...o.prices);
  switch (key) {
    case 'favorites': case 'favSingles':
      if (side === 'draw') return o.fair < 0.34 ? { vote: -1, why: 'A draw at ' + pct(o.fair) + ' is never a favourite. Against.' } : { vote: 0, why: 'I do not back draws.' };
      if (o.fair >= 0.6 && o.price >= 1.2 && o.price <= 1.8) return { vote: 1, why: 'The market gives ' + name + ' ' + pct(o.fair) + ' at ' + odds(o.price) + '. My kind of favourite.' };
      return o.fair < 0.5 ? { vote: -1, why: pct(o.fair) + ' is not a favourite. I pass.' } : { vote: 0, why: 'Close, but outside my 1.20–1.80 range.' };
    case 'price': case 'sharpSingles': case 'skeptic': case 'unhinged': {
      if (books < 2) return { vote: 0, why: 'One bookmaker only. I cannot tell if ' + odds(o.price) + ' is a good price.' };
      const edge = best * o.fair - 1;
      if (edge >= 0.01) return { vote: 1, why: 'Best price ' + odds(best) + ': about ' + (edge * 100).toFixed(1) + '% better than fair.' };
      return { vote: key === 'skeptic' ? -1 : 0, why: key === 'skeptic' ? 'Nobody pays more than fair for ' + name + '. Not convinced.' : 'The price for ' + name + ' is fair at best.' };
    }
    case 'elo': case 'poisson': {
      const p = model?.[key]?.[side];
      if (!Number.isFinite(p)) return { vote: 0, why: 'I do not know these teams well enough.' };
      if (p >= o.fair + 0.02) return { vote: 1, p, why: 'I make ' + name + ' ' + pct(p) + ', the market ' + pct(o.fair) + '. I back it.' };
      if (p <= o.fair - 0.05) return { vote: -1, p, why: 'I only make ' + name + ' ' + pct(p) + ' against the market’s ' + pct(o.fair) + '. Overrated.' };
      return { vote: 0, p, why: 'I make ' + name + ' ' + pct(p) + ', about what the market says.' };
    }
    case 'slips': case 'slipsScaled':
      if (!slipMatchAllowed(match, id => insight?.facts?.homeLeague?.[id === match.homeId ? 0 : 1] || undefined)) return { vote: 0, why: 'Not my league or teams. No view.' };
      if (side === 'draw') return { vote: 0, why: 'Draws never go on my slips.' };
      if (o.price < 1.3) return { vote: -1, why: odds(o.price) + ' is too short for a slip.' };
      return o.fair >= 0.5 ? { vote: 1, why: 'Top league, ' + odds(o.price) + ', ' + pct(o.fair) + ' by the market. Goes on a slip.' } : { vote: 0, why: 'Too risky for a slip.' };
    case 'reborn': case 'rebornScaled': case 'rebornPlus': {
      if (side === 'draw') {
        if (key === 'rebornPlus') return { vote: 0, why: 'I only cover the draw as part of an away X2, never on its own.' };
        const strong = ['home', 'away'].map(s => formOf(insight?.facts, s)).some(f => f.ok);
        return strong ? { vote: -1, why: 'One of these teams is in real form. I do not see a draw.' } : { vote: 0, why: 'I only back wins.' };
      }
      const form = formOf(insight?.facts, side);
      if (form.ok === null) return { vote: 0, why: form.why };
      if (!form.ok) return { vote: -1, why: name + ' has ' + form.why };
      if (!rebornTable(standings, match, side)) return { vote: -1, why: name + ' is below the opponent in the table.' };
      return { vote: 1, why: name + ': ' + form.why + ' Fits my rules.' };
    }
    case 'tester':
      if (!tip) return { vote: 0, why: 'My tipster did not tip this match.' };
      return tip.side === side ? { vote: 1, why: 'My tipster backs this: ' + tip.text } : { vote: -1, why: 'My tipster backs ' + tip.text + ' instead.' };
    default: return { vote: 0, why: 'No view.' };
  }
}

/**
 * The whole sitting for one match.
 * state: the dashboard state (tickets, ais, standings). insight: matchInsights[match.id].
 */
export function conclave(match, { state, insight, now = Date.now() }) {
  const mk = market(match, now);
  const model = { elo: insight?.elo || null, poisson: insight?.poisson || null };
  const tickets = (state.tickets || []).filter(t => t.source === 'ai' && t.selections.some(l => l.matchId === match.id));
  const picked = tickets.map(t => ({ key: t.strategy, name: AIS[t.strategy]?.name || t.strategy, status: t.status, id: t.id,
    selections: t.selections.filter(l => l.matchId === match.id).map(l => l.selection) }));
  const tipTicket = tickets.find(t => t.strategy === 'tester');
  const tipLeg = tipTicket?.selections.find(l => l.matchId === match.id);
  const tip = tipLeg && { side: tipLeg.side === 'home' || tipLeg.selection === match.home_team ? 'home' : tipLeg.side === 'away' || tipLeg.selection === match.away_team ? 'away' : 'draw', text: tipLeg.selection };
  const c = { match, mk, model, insight, standings: state.standings, tip };
  const votes = weights(state);
  const members = COUNCIL_KEYS.map(key => ({ key, name: AIS[key].name, weight: votes[key]?.weight || 0, muted: votes[key]?.muted || null,
    picked: picked.filter(p => p.key === key), why: picked.some(p => p.key === key) ? null : whyNot(key, c) }));
  const outcomes = SIDES.filter(s => mk[s]).map(side => {
    const opinions = members.filter(m => !m.muted).map(m => ({ key: m.key, name: m.name, weight: m.weight, ...vote(m.key, side, c) }));
    const voices = opinions.filter(o => o.vote !== 0 && o.weight > 0);
    const total = voices.reduce((s, o) => s + o.weight, 0);
    const chance = total ? voices.reduce((s, o) => s + o.weight * (o.p ?? mk[side].fair), 0) / total : mk[side].fair;
    const yes = opinions.filter(o => o.vote > 0).reduce((s, o) => s + o.weight, 0), no = opinions.filter(o => o.vote < 0).reduce((s, o) => s + o.weight, 0);
    const value = chance * mk[side].price - 1;
    return { side, label: side === 'draw' ? 'Draw' : (side === 'home' ? match.home_team : match.away_team) + ' to win',
      price: mk[side].price, bookmaker: mk[side].bookmaker, fair: mk[side].fair,
      elo: model.elo?.[side] ?? null, poisson: model.poisson?.[side] ?? null, chance, value, yes, no, opinions,
      verdict: verdict(chance, value, yes, no, opinions) };
  });
  const top = [...outcomes].sort((a, b) => b.chance - a.chance)[0];
  return { match, picked, members, outcomes, nobody: !picked.length, likeliest: top,
    chair: chair(match, picked, outcomes), ruling: matchRuling(outcomes) };
}

/** How good a price is for its chance: value = chance x price - 1. */
export function grade(value) {
  return value >= 0.03 ? 'good' : value >= -0.03 ? 'fair' : value >= -0.12 ? 'poor' : 'bad';
}
const GRADE = { good: 'Good bet', fair: 'Fair bet', poor: 'Poor bet', bad: 'Bad bet' };
const perRon = value => (1 + value).toFixed(2) + ' RON back for every 1 RON staked';

function verdict(chance, value, yes, no, opinions) {
  const backers = opinions.filter(o => o.vote > 0).length;
  if (backers >= 3 && yes >= 2 * no && value > -0.05) return 'Carried. The conclave would back it.';
  if (no * 2 > yes && no > 0) return 'Rejected: too much weight against.';
  if (value <= -0.05) return 'Rejected: the price is too short for the chance.';
  return 'Rejected: not enough voices for it.';
}

/**
 * Your own price (owner, 24 Dec 2026): Superbet or Betano often pay a little more than the one bookmaker the feed
 * has. The same rule as the chair's: value = the conclave's chance x your price - 1, graded the same way.
 */
export function priceCheck(outcome, price) {
  const p = Number(String(price).replace(',', '.'));
  if (!outcome || !(p > 1.01 && p < 1000)) return null;
  const value = outcome.chance * p - 1, g = grade(value), needs = 1 / p;
  const lead = g === 'good' ? 'A good price.' : g === 'fair' ? 'A fair price: no edge either way.' : g === 'poor' ? 'A poor price.' : 'A bad price.';
  const edgeAt = (1.03 / outcome.chance);
  return { grade: g, value, needs, edgeAt, text: lead + ' At ' + odds(p) + ' it needs ' + pct(needs) + '; the conclave gives it ' + pct(outcome.chance) + '. About ' + perRon(value) + '.'
    + (g === 'good' ? '' : ' It turns good from about ' + odds(edgeAt) + '.') };
}

/** The chair's verdict on a match: which outcome, if any, is worth a bet. */
function matchRuling(outcomes) {
  const best = [...outcomes].sort((a, b) => b.value - a.value)[0];
  return { ...ruleOn(best), value: best.value, side: best.side, price: best.price, label: best.side === 'draw' ? 'The draw' : best.label };
}
function ruleOn(best) {
  const g = grade(best.value);
  const name = best.side === 'draw' ? 'the draw' : best.label;
  const carried = best.verdict.startsWith('Carried');
  if (g === 'good' && carried) return { grade: g, headline: 'Back ' + name + ' at ' + odds(best.price) + '.', detail: 'The conclave makes it ' + pct(best.chance) + ' and the price needs only ' + pct(1 / best.price) + ': about ' + perRon(best.value) + ', on average.' };
  if (g === 'good') return { grade: 'fair', headline: name.charAt(0).toUpperCase() + name.slice(1) + ' looks a little underpriced, but the room is split.', detail: 'Value on paper (' + perRon(best.value) + '), yet not enough AIs stand behind it. A small bet at most.' };
  if (g === 'fair') return { grade: g, headline: 'No real bet here. ' + name.charAt(0).toUpperCase() + name.slice(1) + ' is the fairest price.', detail: 'About ' + perRon(best.value) + '. Fine for fun; there is no edge either way.' };
  return { grade: g, headline: 'Leave this match alone.', detail: 'Even the best price, ' + name + ' at ' + odds(best.price) + ', gives only ' + perRon(best.value) + ' on average.' };
}

function chair(match, picked, outcomes) {
  const title = match.home_team + ' vs ' + match.away_team;
  const draw = outcomes.find(o => o.side === 'draw');
  const top = [...outcomes].sort((a, b) => b.chance - a.chance)[0];
  const lines = [];
  lines.push(picked.length ? title + ': ' + [...new Set(picked.map(p => p.name))].join(', ') + (picked.length === 1 ? ' picked it.' : ' picked it.')
    : title + ': none of the ' + COUNCIL_KEYS.length + ' AIs picked it. Each one says why below.');
  lines.push('Most likely, by the conclave: ' + (top.side === 'draw' ? 'a draw' : top.label.replace(' to win', ' winning')) + ', about ' + pct(top.chance) + '.');
  if (draw) {
    const inN = Math.max(2, Math.round(1 / draw.chance));
    lines.push('A draw: about ' + pct(draw.chance) + ', so roughly 1 game in ' + inN + ' like this ends level. ' +
      (draw.chance >= 0.34 ? 'That is a real chance.' : draw.chance >= 0.27 ? 'Possible, not likely.' : 'Unlikely.') +
      ' At ' + odds(draw.price) + ' the draw ' + (draw.value >= 0 ? 'pays a little more than it should.' : 'pays ' + Math.round(-draw.value * 100) + '% less than it should, on average.'));
  }
  return lines;
}

/* ------------------------------------------------------- a whole ticket --- */

const legSide = (leg, match) => leg.side && (!leg.market || leg.market === 'h2h') ? leg.side
  : leg.selection === 'Draw' ? 'draw' : match && leg.selection === match.home_team ? 'home' : match && leg.selection === match.away_team ? 'away'
  : leg.teams && leg.selection === leg.teams[0] ? 'home' : leg.teams && leg.selection === leg.teams[1] ? 'away' : null;

function legResult(leg, status) {
  if (leg.result === 'cancelled') return 'cancelled';
  const m = String(leg.result || '').match(/(\d+)\D+(\d+)/);
  if (!m) return null;
  return { score: m[1] + '-' + m[2] };
}

/**
 * The conclave on a whole ticket: every match on it, the conclave's chance for each pick
 * (its own vote while the match is still to come, else the market's fair chance stored
 * when the ticket was placed), the weakest link, and what the ticket is worth.
 * legOutcome: (leg) => 'won' | 'lost' | null, passed in so this file stays small.
 */
export function ticketSitting(ticket, { state, insights = {}, matches = [], now = Date.now(), legOutcome = () => null }) {
  const byId = new Map(matches.map(m => [String(m.id), m]));
  const units = [];
  for (const leg of ticket.selections) {
    const match = byId.get(String(leg.matchId));
    const started = Date.parse(match ? match.commence_time : leg.matchDate) <= now;   // a later match may simply not be in the feed yet
    const outcome = leg.result === 'cancelled' ? 'cancelled' : legOutcome(leg);
    const side = legSide(leg, match);
    let live = null;
    if (match && !started && side && (!leg.market || leg.market === 'h2h')) {
      try { live = conclave(match, { state, insight: insights[match.id], now }).outcomes.find(o => o.side === side) || null; } catch { live = null; }
    }
    const market = live?.fair ?? leg.marketProbability ?? leg.referenceProbability ?? null;
    const unit = {
      matchId: String(leg.matchId), title: leg.matchTitle || (leg.teams || []).join(' vs '), pick: leg.selection, price: Number(leg.price),
      builderId: leg.builderId || null, builderPrice: leg.builderPrice || null, kickoff: leg.matchDate,
      market, chance: live?.chance ?? market ?? 1 / Number(leg.price), source: live ? 'conclave' : market != null ? 'market' : 'price',
      backers: live ? live.opinions.filter(o => o.vote > 0).sort((a, b) => b.weight - a.weight) : [],
      doubters: live ? live.opinions.filter(o => o.vote < 0).sort((a, b) => b.weight - a.weight) : [],
      yes: live?.yes ?? 0, no: live?.no ?? 0, value: (live?.chance ?? market ?? 1 / Number(leg.price)) * Number(leg.price) - 1,
      verdict: live?.verdict || null, outcome, result: legResult(leg)?.score || null, started,
    };
    units.push(unit);
  }
  // A Bet Builder counts as one bet at its own price (the legs of one match are not independent).
  const groups = [];
  for (const u of units) {
    if (!u.builderId) { groups.push({ legs: [u], price: u.price, chance: u.chance }); continue; }
    let g = groups.find(x => x.builderId === u.builderId);
    if (!g) { g = { builderId: u.builderId, legs: [], price: Number(u.builderPrice) || 1, chance: Math.min(1, 1.05 / (Number(u.builderPrice) || 1)) }; groups.push(g); }
    g.legs.push(u);
  }
  const odds = Number(ticket.totalOdds) || groups.reduce((p, g) => p * g.price, 1);
  const open = groups.filter(g => !g.legs.some(l => l.outcome === 'won' || l.outcome === 'lost' || l.outcome === 'cancelled'));
  const chance = groups.reduce((p, g) => p * (g.legs.some(l => l.outcome === 'lost') ? 0 : g.legs.every(l => l.outcome === 'won' || l.outcome === 'cancelled') ? 1 : g.chance), 1);
  const before = groups.reduce((p, g) => p * g.chance, 1);
  const value = before * odds - 1;
  const weakest = [...groups].filter(g => !g.legs.some(l => l.outcome || l.started)).sort((a, b) => a.chance - b.chance)[0] || null;
  const failed = units.filter(u => u.outcome === 'lost');
  const who = ticket.source === 'manual' ? 'You' : AIS[ticket.strategy]?.name || ticket.strategy;
  const n = groups.length;
  const lines = [];
  lines.push(who + (ticket.source === 'manual' ? ' placed' : ' placed') + ' this ticket: ' + n + (n === 1 ? ' pick' : ' picks') + ' at ' + odds.toFixed(2) + ', ' + Number(ticket.stake).toFixed(2) + ' RON to win ' + Number(ticket.potentialReturn).toFixed(2) + ' RON.');
  lines.push((n > 1 ? 'Every pick must win. Together that is about ' : 'Its chance is about ') + pct(before) + ', roughly 1 in ' + Math.max(1, Math.round(1 / before)) +
    '. The price needs ' + pct(1 / odds) + ', so ' + (value >= 0 ? 'on average it pays ' + Math.round(value * 100) + '% more than it costs.' : 'on average it gives back ' + (1 + value).toFixed(2) + ' RON for every 1 RON staked.'));
  if (ticket.status === 'won') lines.push('It won. ' + (before < 0.25 ? 'Against the odds: the conclave tips its hat.' : 'As it should, more often than not.'));
  else if (ticket.status === 'lost') lines.push('It lost' + (failed.length ? ': ' + failed.map(f => f.title + ' (' + f.pick + (f.result ? ', ' + f.result : '') + ')').join(' and ') + ' let it down.' : '.'));
  else if (ticket.status === 'void') lines.push('It was refunded.');
  else if (units.some(u => u.started && !u.outcome)) lines.push('Some matches have started or been played; their results count once the whole ticket settles.');
  else if (open.length < n) lines.push(n - open.length + ' of ' + n + ' decided so far; the chance of the whole ticket from here is ' + pct(chance) + '.');
  if (weakest && ticket.status === 'pending') lines.push('Weakest link: ' + weakest.legs[0].title + ', ' + weakest.legs.map(l => l.pick).join(' + ') + ' at ' + pct(weakest.chance) + '.');
  const doubted = units.filter(u => u.doubters.length > u.backers.length);
  if (doubted.length) lines.push('The conclave doubts ' + doubted.map(u => u.pick).join(', ') + '.');
  return { ticket, who, units, groups, odds, chance, before, value, weakest, chair: lines, ruling: ticketRuling(ticket, groups, units, before, odds, value) };
}

/** The chair's verdict on a ticket: good, fair, poor or bad, and the pick it would take out. */
function ticketRuling(ticket, groups, units, before, odds, value) {
  const g = grade(value), n = groups.length;
  const settled = ['won', 'lost', 'void'].includes(ticket.status);
  const lead = settled ? 'When it was placed, this was a ' + GRADE[g].toLowerCase() + '.' : GRADE[g] + '.';
  const why = g === 'good' ? 'The conclave expects it to pay more than it costs: about ' + perRon(value) + '.'
    : g === 'fair' ? 'You pay about what it is worth: ' + perRon(value) + '. No edge either way; fine for fun.'
    : 'On average you get ' + perRon(value) + '.' + (n > 2 ? ' Every extra pick adds the bookmaker\u2019s margin again, and ' + n + ' picks add up.' : '');
  // Which single pick, taken out, would help the most.
  let cut = null;
  if (!settled && n > 1) for (const grp of groups) {
    if (grp.legs.some(l => l.started || l.outcome)) continue;
    const without = (before / grp.chance) * (odds / grp.price) - 1;
    if (without > value + 0.01 && (!cut || without > cut.without)) cut = { title: grp.legs[0].title, pick: grp.legs.map(l => l.pick).join(' + '), without };
  }
  const tip = cut ? 'If it were the chair\u2019s ticket: take out ' + cut.pick + ' (' + cut.title + '). Without it the ticket gives ' + perRon(cut.without) + '.' : null;
  const against = units.filter(u => u.no > u.yes && u.no > 0);
  const warn = !settled && against.length ? 'The room leans against ' + against.map(u => u.pick).join(', ') + '.' : null;
  return { grade: g, headline: lead, detail: [why, warn, tip].filter(Boolean).join(' ') };
}
