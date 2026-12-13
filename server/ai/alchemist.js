// How the Alchemist bets: only strategies that passed its exam (server/alchemy.js), as singles, 2% of the wallet each.
// A live match is turned into the same facts the old seasons have, so a strategy means the same thing in both.
import { formOf, priceFor } from '../alchemy.js';
import { SIM_LEAGUES } from '../../src/services/simLeagues.js';
import { EXCHANGE, WINDOW_HOURS, place, readOptions, upcoming } from './strategies.js';

const CODE = Object.fromEntries(Object.entries(SIM_LEAGUES).map(([code, l]) => [l.id, code]));
const SIDES = ['home', 'draw', 'away', 'over', 'under'];
export const STAKE = { share: 0.02, exposure: 0.15, minBooks: 5 };

/** League games per team since the summer: Map teamId -> [{ t, gf, ga }], oldest first. */
export function seasonGames(results, now = Date.now()) {
  const d = new Date(now), start = Date.UTC(d.getUTCFullYear() - (d.getUTCMonth() < 6 ? 1 : 0), 6, 1), out = new Map();
  const add = (id, t, gf, ga) => { if (!out.has(id)) out.set(id, []); out.get(id).push({ t, gf, ga }); };
  for (const r of results.filter(r => CODE[r.league] && r.date >= start).sort((a, b) => a.date - b.date)) { add(r.homeId, r.date, r.homeScore, r.awayScore); add(r.awayId, r.date, r.awayScore, r.homeScore); }
  return out;
}

/** A live match as the laboratory sees one, with the offer behind every price. Null outside its 11 leagues. */
export function liveMatch(match, games, now) {
  const league = CODE[match.league];
  if (!league) return null;
  const t = Date.parse(match.commence_time), options = readOptions(match, now).filter(o => o.market === 'h2h' || (o.market === 'total' && o.line === 2.5));
  const extra = new Set((match.bookmakers || []).filter(b => b.extra).map(b => b.title)), at = (list, side) => list.find(o => o.side === side);
  const own = options.filter(o => !extra.has(o.bookmaker)), sharp = options.filter(o => /pinnacle/i.test(o.bookmaker));
  const books = new Set(options.filter(o => o.market === 'h2h').map(o => o.bookmaker));
  const one = SIDES.map(s => at(own, s)), best = SIDES.map((s, i) => i < 3 && books.size >= STAKE.minBooks
    ? options.filter(o => o.side === s && !/pinnacle/i.test(o.bookmaker) && !EXCHANGE.test(o.bookmaker)).sort((a, b) => b.price - a.price)[0] : undefined);
  return { league, t, month: new Date(t).getUTCMonth() + 1, form: [match.homeId, match.awayId].map(id => formOf((games?.get(id) || []).filter(g => g.t < t), t)),
    one: one.map(o => o?.price || 0), best: best.map(o => o?.price || 0), sharp: SIDES.map(s => at(sharp, s)?.fair || 0), offers: { one, best } };
}

export function alchemist(wallet, matches, { now = Date.now(), models, strategies = [] } = {}) {
  if (!strategies.length || !models?.lab) return [];
  const candidates = [];
  for (const match of upcoming(matches, now, WINDOW_HOURS)) {
    const m = liveMatch(match, models.lab, now);
    if (!m) continue;
    for (const s of strategies) {
      if (!priceFor(s.idea, m)) continue;
      const option = m.offers[s.idea.book === 'best' ? 'best' : 'one'][s.idea.bet];
      candidates.push({ match, option, score: s.roi || 0, probability: option.fair, details: { marketProbability: option.fair, idea: s.id }, rationale: s.words });
    }
  }
  return place(wallet, candidates, { strategy: 'alchemist', exposure: STAKE.exposure, perScan: 4, now, minLegs: 1, maxLegs: 1, maxOdds: 20, stake: (_, bankroll) => Math.max(100, Math.floor(bankroll * STAKE.share)) })
    .map(t => ({ ...t, idea: t.selections[0].idea, rationale: 'From exam ' + (strategies.find(s => s.id === t.selections[0].idea)?.exam || '') }));
}
