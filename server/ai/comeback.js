// The Comeback (owner, 21 Dec 2026): small bets on half-time/full-time turnarounds in Asian leagues. 2/1 = the home team
// trails at half-time and wins; 1/2 = the away team does. One bet per match, on the favourite's comeback only: a clear
// favourite turns a match around about three times as often as an outsider.
// No feed has these prices, so the price is estimated from how often it really happens, with a bookmaker-like margin.
// It is expected to lose about 17% of what it stakes; it is here for fun.
import { place, readOptions, upcoming, WINDOW_HOURS } from './strategies.js';

// ESPN league numbers. Goal minutes and half-time scores were checked in all four, so every bet can be settled.
// Japan (from February) and China join by themselves when their matches come with odds.
export const ASIA = { 21231: 'Saudi Pro League', 3906: 'A-League', 750: 'J1 League', 8376: 'Chinese Super League' };
export const COMEBACK = { stake: 2, minFair: 0.5, maxFair: 0.8, margin: 1.2, perScan: 4, exposure: 0.15 };

// How often a team trails at half-time and wins, by its fair chance to win the match: 56,260 matches with half-time
// scores from 12 European leagues; 4,794 matches from Japan and China follow the same line.
const RATES = [[0.45, 0.0298], [0.55, 0.0328], [0.65, 0.0358], [0.75, 0.0368], [0.90, 0.0332]];
export function comebackChance(fair) {
  const i = RATES.findIndex(([x]) => fair <= x);
  if (i === 0) return RATES[0][1];
  if (i < 0) return RATES.at(-1)[1];
  const [[x0, y0], [x1, y1]] = [RATES[i - 1], RATES[i]];
  return y0 + (y1 - y0) * (fair - x0) / (x1 - x0);
}

export function comeback(wallet, matches, { now = Date.now() } = {}) {
  const candidates = [];
  for (const match of upcoming(matches, now, WINDOW_HOURS)) {
    if (!ASIA[match.league] || match.resumed) continue;
    const options = readOptions(match, now, { includeExtra: false }).filter(o => o.market === 'h2h');
    for (const side of ['home', 'away']) {
      const fair = options.find(o => o.side === side)?.fair;
      if (!(fair >= COMEBACK.minFair && fair <= COMEBACK.maxFair)) continue;
      const probability = comebackChance(fair), bet = side === 'home' ? '2/1' : '1/2', team = side === 'home' ? match.home_team : match.away_team;
      candidates.push({ match, score: probability, probability, details: { probability, estimated: true },
        option: { market: 'ht_ft', side: bet, selection: 'Half-time/full-time ' + bet + ': ' + team + ' behind at half-time, then win', bookmaker: 'Estimated',
          price: Math.floor(100 / (probability * COMEBACK.margin)) / 100 },
        rationale: team + ' has a ' + (fair * 100).toFixed(0) + '% chance to win; teams this strong come back like this in ' + (probability * 100).toFixed(1) + '% of matches. Estimated price.' });
    }
  }
  return place(wallet, candidates, { strategy: 'comeback', exposure: COMEBACK.exposure, perScan: COMEBACK.perScan, now, minLegs: 1, maxLegs: 1, maxOdds: 50, stake: () => COMEBACK.stake * 100 })
    .map(t => ({ ...t, estimatedPrice: true, rationale: 'Small bet on a turnaround at an estimated ' + t.totalOdds.toFixed(2) }));
}
