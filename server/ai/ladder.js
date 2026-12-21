// The ladders (owner, 21 Dec 2026; "scărița"): start with a small sum, win a ticket, put everything it paid on the
// next one, and so on until the last step. One lost ticket ends the ladder; then a new one starts with the same small sum.
// The two ladders were chosen on about 50,000 old matches (11 European leagues, 2012 to 2026): favourites at 1.15 to 1.35
// lost almost nothing per bet, while at 1.45 to 1.70 about 2.6% was lost at every step, and all-in multiplies that.
// Going all-in adds no value: it only trades many small losses for a rare big win.
import { place, readOptions, upcoming } from './strategies.js';

export const LADDERS = {
  ladder: { steps: 6, legs: 1, lo: 1.15, hi: 1.35 },      // calm: one favourite per step
  ladderTwo: { steps: 5, legs: 2, lo: 1.12, hi: 1.30 },   // brave: two favourites per step
};
export const START = 20;    // RON on the first step
const HOURS = 36;           // how far ahead a step looks for its match

/**
 * Where a ladder stands, read from its own tickets (one open ticket at a time):
 * { no, step, stake (RON), open }. A refunded ticket is not a step: the same step is played again.
 */
export function ladderAt(tickets, key) {
  const last = tickets.filter(t => t.strategy === key && t.ladder)
    .reduce((a, t) => !a || Date.parse(t.datePlaced) > Date.parse(a.datePlaced) ? t : a, null);
  if (!last) return { no: 1, step: 1, stake: START, open: false };
  const { no, step, of } = last.ladder;
  if (last.status === 'pending' || last.status === 'void') return { no, step, stake: last.stake, open: last.status === 'pending' };
  if (last.status === 'won' && step < of) return { no, step: step + 1, stake: last.potentialReturn, open: false };
  return { no: no + 1, step: 1, stake: START, open: false };
}

export function ladder(wallet, matches, { now = Date.now(), key = 'ladder' } = {}) {
  const rule = LADDERS[key], at = ladderAt(wallet.tickets, key);
  if (at.open) return [];
  const candidates = [];
  for (const match of upcoming(matches, now, HOURS)) {
    if (match.resumed) continue;   // an abandoned game that will be finished later: bookmakers do not offer it
    const quotes = readOptions(match, now, { includeExtra: false }).filter(o => o.market === 'h2h');
    const sharp = readOptions(match, now).filter(o => o.market === 'h2h' && /pinnacle/i.test(o.bookmaker));
    for (const side of ['home', 'away']) {
      const best = quotes.filter(o => o.side === side).sort((a, b) => b.price - a.price)[0];
      if (!best || best.price < rule.lo || best.price > rule.hi) continue;
      const fair = sharp.find(o => o.side === side)?.fair ?? best.fair;
      candidates.push({ match, option: best, score: fair * best.price, probability: fair, details: { marketProbability: fair },
        rationale: 'Favourite at ' + (fair * 100).toFixed(1) + '% fair chance' });
    }
  }
  // place() keeps the stake inside the wallet, so the last ladder of a poor wallet starts with what is left.
  return place(wallet, candidates, { strategy: key, exposure: 1, perScan: 1, now, minLegs: rule.legs, maxLegs: rule.legs, maxOdds: 2, stake: () => Math.round(at.stake * 100) })
    .map(t => ({ ...t, ladder: { no: at.no, step: at.step, of: rule.steps },
      rationale: 'Ladder ' + at.no + ', step ' + at.step + ' of ' + rule.steps + ': ' + t.stake.toFixed(2) + ' RON, all of it, at ' + t.totalOdds.toFixed(2) }));
}
