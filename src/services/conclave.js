// The conclave: a hidden page where the council sits on ONE match of your choice.
// Every AI says whether it picked the match, and if not, the rule that kept it out;
// then each one votes on the home win, the draw and the away win, in its own voice.
// Built in the browser from what the dashboard already has (prices, model numbers,
// form facts, tables, tickets). The reasons follow each AI's main rules; the engine
// has a few more limits (wallet, open tickets, ticket size) that are not repeated here.
import { AIS } from './aiCatalog.js';
import { slipMatchAllowed } from './eligibleCompetition.js';
import { readOptions } from '../../server/ai/strategies.js';
import { weights } from '../../server/council.js';
import { REBORN, PLUS, rebornMatchAllowed, rebornTable } from '../../server/ai/reborn.js';

const pct = v => Math.round(v * 100) + '%';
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
  const members = Object.keys(AIS).map(key => ({ key, name: AIS[key].name, weight: votes[key]?.weight || 0, muted: votes[key]?.muted || null,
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
    chair: chair(match, picked, outcomes) };
}

function verdict(chance, value, yes, no, opinions) {
  const backers = opinions.filter(o => o.vote > 0).length;
  if (backers >= 3 && yes >= 2 * no && value > -0.05) return 'Carried. The conclave would back it.';
  if (no * 2 > yes && no > 0) return 'Rejected: too much weight against.';
  if (value <= -0.05) return 'Rejected: the price is too short for the chance.';
  return 'Rejected: not enough voices for it.';
}

function chair(match, picked, outcomes) {
  const title = match.home_team + ' vs ' + match.away_team;
  const draw = outcomes.find(o => o.side === 'draw');
  const top = [...outcomes].sort((a, b) => b.chance - a.chance)[0];
  const lines = [];
  lines.push(picked.length ? title + ': ' + [...new Set(picked.map(p => p.name))].join(', ') + (picked.length === 1 ? ' picked it.' : ' picked it.')
    : title + ': none of the ' + Object.keys(AIS).length + ' AIs picked it. Each one says why below.');
  lines.push('Most likely, by the conclave: ' + (top.side === 'draw' ? 'a draw' : top.label.replace(' to win', ' winning')) + ', about ' + pct(top.chance) + '.');
  if (draw) {
    const inN = Math.max(2, Math.round(1 / draw.chance));
    lines.push('A draw: about ' + pct(draw.chance) + ', so roughly 1 game in ' + inN + ' like this ends level. ' +
      (draw.chance >= 0.34 ? 'That is a real chance.' : draw.chance >= 0.27 ? 'Possible, not likely.' : 'Unlikely.') +
      ' At ' + odds(draw.price) + ' the draw ' + (draw.value >= 0 ? 'pays a little more than it should.' : 'pays ' + Math.round(-draw.value * 100) + '% less than it should, on average.'));
  }
  return lines;
}
