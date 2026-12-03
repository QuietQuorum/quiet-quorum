// Builds three alternative practice tickets from the live markets for the
// "Screen selections" window on the Markets page. Chances are the market's own
// (bookmaker margin removed): nothing here claims to beat the bookmaker.
import { powerDevig } from '../../server/ai/math.js';
import { REBORN_LEAGUES } from '../../server/ai/reborn.js';
import { fixtureDay } from './fixtureDay.js';

const HOUR = 3600000;

/** What each style may use: markets, chance and price per pick, number of matches, combined odds. */
export const STYLES = {
  safe: { name: 'Safe', hint: '1 to 3 strong favourites', markets: ['h2h'], minChance: 0.6, price: [1.1, 1.7], legs: [1, 3], odds: [1.2, 2.6] },
  main: { name: 'Main ticket', hint: '2 to 4 favourites at total odds 2.00 to 3.00', markets: ['h2h'], draws: false, minChance: 0.5, price: [1.18, 1.75], legs: [2, 4], odds: [2, 3] },
  bomb: { name: 'Bomb', hint: '6 to 10 favourites, high total odds, small stake', markets: ['h2h'], draws: false, minChance: 0.5, price: [1.18, 1.9], legs: [6, 10], odds: [6, 150] },
  goals: { name: 'Goals', hint: 'Over or under goals only', markets: ['total'], minChance: 0.45, price: [1.3, 2.3], legs: [1, 4], odds: [1.5, 8] },
  mixed: { name: 'Mixed', hint: 'Results, goals and handicaps together', markets: ['h2h', 'total', 'handicap'], draws: false, minChance: 0.5, price: [1.25, 2], legs: [2, 5], odds: [2.2, 10] },
  outsiders: { name: 'Outsiders', hint: 'Underdogs and draws: rarely win, pay well', markets: ['h2h'], maxChance: 0.4, minChance: 0.15, price: [2.4, 7], legs: [1, 3], odds: [2.5, 60] },
  value: { name: 'Better price', hint: 'Prices above what the other bookmakers offer', markets: ['h2h'], value: true, minChance: 0.15, price: [1.2, 5], legs: [1, 3], odds: [1.2, 40] },
};

const NAMES = ['home', 'draw', 'away'];

/** Every usable outcome of one bookmaker's market, with the margin-free chance. */
function outcomesOf(match, market) {
  let list;
  if (market.key === 'h2h') {
    const names = [match.home_team, 'Draw', match.away_team];
    list = names.map((name, i) => { const o = market.outcomes?.find(x => x.name === name); return o && { selection: name, side: NAMES[i], price: Number(o.price), details: {} }; });
  } else list = (market.outcomes || []).map(o => ({ selection: (market.title || market.key) + ' - ' + o.name, side: o.side, price: Number(o.price),
    details: { market: market.key, side: o.side, line: o.line } }));
  if (list.length < 2 || list.some(o => !o || !(o.price > 1))) return [];
  const fair = powerDevig(list.map(o => o.price));
  if (!fair || fair.margin > 0.12) return [];
  return list.map((o, i) => ({ ...o, market: market.key, chance: fair.probabilities[i] }));
}

/** The picks one match offers for a style, best chance first. */
function picksOf(match, style) {
  const books = (match.bookmakers || []).filter(b => b.title);
  const own = books.find(b => !b.extra) || books[0];
  if (!own) return [];
  const quotes = b => (b.markets || []).filter(m => style.markets.includes(m.key)).flatMap(m => outcomesOf(match, m).map(o => ({ ...o, bookmaker: b.title })));
  let list = quotes(own);
  if (style.value) {
    // Each bookmaker's price against the fair price at all the others.
    const all = books.map(quotes);
    list = all.flatMap((mine, i) => mine.flatMap(o => {
      const others = all.flatMap((q, j) => j === i ? [] : q.filter(x => x.side === o.side).map(x => x.chance));
      if (!others.length || /betfair|matchbook|smarkets|pinnacle/i.test(o.bookmaker)) return [];
      const chance = others.reduce((s, p) => s + p, 0) / others.length;
      const edge = chance * o.price - 1;
      return edge >= 0.01 && edge <= 0.08 ? [{ ...o, chance, edge }] : [];
    }));
  }
  return list.filter(o => o.price >= style.price[0] && o.price <= style.price[1] && o.chance >= (style.minChance || 0) && o.chance <= (style.maxChance ?? 1) &&
    !(style.draws === false && o.side === 'draw')).map(o => ({ ...o, match })).sort((a, b) => b.chance - a.chance);
}

const odds = legs => legs.reduce((p, l) => p * l.price, 1);
const chance = legs => legs.reduce((p, l) => p * l.chance, 1);

// The three alternatives: what each one prefers in a pick, and in a whole ticket.
const ALTERNATIVES = [
  { name: 'Most likely', hint: 'The best chance of winning in this style', leg: l => l.chance, ticket: (legs) => chance(legs) },
  { name: 'Balanced', hint: 'Between chance and payout', leg: l => l.chance * Math.sqrt(l.price), ticket: (legs, range) => -Math.abs(Math.log(odds(legs) / Math.sqrt(range[0] * range[1]))) },
  { name: 'Biggest payout', hint: 'The highest odds this style allows', leg: l => l.price, ticket: (legs) => odds(legs) },
];

/** One pick per match, in the order an alternative prefers; picks already used come last. */
function poolFor(picks, alternative, used) {
  const byMatch = new Map();
  for (const p of picks) {
    const score = alternative.leg(p);
    if (!byMatch.has(p.match.id) || byMatch.get(p.match.id).score < score) byMatch.set(p.match.id, { ...p, score });
  }
  return [...byMatch.values()].sort((a, b) => Number(used.has(a.match.id)) - Number(used.has(b.match.id)) || b.score - a.score);
}

function build(pool, style, alternative, size) {
  const [min, max] = size ? [size, size] : style.legs, [lo, hi] = style.odds;
  // A chosen number of matches may need wider total odds than the style's own.
  const fits = legs => size ? true : odds(legs) >= lo && odds(legs) <= hi;
  let best = null, bestScore = -Infinity;
  const consider = legs => {
    if (legs.length < min || !fits(legs)) return;
    const score = alternative.ticket(legs, style.odds);
    if (score > bestScore) { best = legs; bestScore = score; }
  };
  if (max <= 4) {
    const top = pool.slice(0, 14);
    const extend = (legs, start) => {
      consider(legs);
      if (legs.length === max || (!size && odds(legs) > hi)) return;
      for (let i = start; i < top.length; i++) extend([...legs, top[i]], i + 1);
    };
    extend([], 0);
  } else for (let n = min; n <= Math.min(max, pool.length); n++) consider(pool.slice(0, n));
  return best;
}

/**
 * Up to three different tickets: [{ name, hint, legs, odds, chance, expected }].
 * options: style, when ('today' | '48h' | 'all'), leagues ('all' | 'europe'), size (0 = automatic).
 */
export function craftTickets(matches, { style: key = 'main', when = 'all', leagues = 'all', size = 0 } = {}, now = Date.now()) {
  const style = STYLES[key];
  const picks = matches.filter(m => {
    const start = Date.parse(m.commence_time);
    if (m.archived || !(start > now) || (m.statusName && m.statusName !== 'STATUS_SCHEDULED')) return false;
    if (when === 'today' && fixtureDay(m.commence_time) !== fixtureDay(new Date(now))) return false;
    if (when === '48h' && start > now + 48 * HOUR) return false;
    return leagues !== 'europe' || REBORN_LEAGUES.has(String(m.league));
  }).flatMap(m => picksOf(m, style));
  const used = new Set(), seen = new Set(), tickets = [];
  for (const alternative of ALTERNATIVES) {
    const legs = build(poolFor(picks, alternative, used), style, alternative, size);
    if (!legs) continue;
    const id = legs.map(l => l.match.id + l.selection).sort().join('|');
    if (seen.has(id)) continue;
    seen.add(id);
    legs.forEach(l => used.add(l.match.id));
    const total = odds(legs), p = chance(legs);
    tickets.push({ name: alternative.name, hint: alternative.hint, odds: total, chance: p, expected: p * total - 1,
      legs: legs.map(({ match, selection, price, chance: c, bookmaker, details, edge, market }) => ({ match, selection, price, chance: c, bookmaker, details, edge, market })) });
  }
  return { tickets, matches: new Set(picks.map(p => p.match.id)).size };
}
