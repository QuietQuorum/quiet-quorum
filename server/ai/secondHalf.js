// Live Goal's second bet (owner, 30 Dec 2026): one more goal in the second half. "If it is 2-0 and the statistics say they
// still play, bet on over 2.5", by the same AI that plays the first half live (firstHalf.js). In minutes 55 to 75 at 2-0, 1-1 or 2-1, when the teams keep hitting the target after the break,
// it bets on the next goal at DraftKings' live price (through ESPN; see getLatePrice in ../feed.js).
//
// What the research on 30 Dec 2026 said:
// - 17,741 matches from 12 leagues: 79.5% have a goal after half-time, 82.2% (plus or minus 0.8) when it is 2-0 at the break.
//   Of a match's expected goals 55% come after half-time.
// - 2,462 matches with the minute of every goal: at 2-0 in minute 60 another goal came in 70% of 348, in minute 70 in 60% of 346.
// - The live prices keep about 9% for the bookmaker, so a usual price is worth about 0.92. No old live prices exist to test on,
//   and what a shot on target is worth is taken from the first half (firstHalf.js): this bet is a trial with practice money.
import { expectedGoals } from './firstHalf.js';
import { place } from './strategies.js';

export const SECOND = { stake: 5, from: 55, to: 75, minOnTarget: 2, minValue: 0.92, maxValue: 1.2, lo: 1.25, hi: 2.6 };
const SHARE = 0.55;        // of a match's expected goals, how many come after half-time
const USUAL = 0.09;        // shots on target a minute, both teams, in a usual second half

/** Of the goals after half-time, how many still come after minute `minute` (fitted on 4,181 second-half goals). */
export const stillToCome = minute => Math.max(0, Math.min(1, (96.5 - minute) / 51.5)) ** 1.06;

/** Chance of one more goal. `goals` = expected in the whole match before kick-off, `since` = { minutes, onTarget } after half-time. */
export function nextGoalChance(goals, { minute, home, away, since }) {
  const lead = Math.abs(home - away), state = lead === 2 && home + away === 2 ? 1.1 : 1.03;
  const more = Math.max(-2, Math.min(3, since.onTarget - USUAL * since.minutes));   // shots on target above a usual match
  return 1 - Math.exp(-SHARE * state * goals * stillToCome(minute) * (1 + 0.07 * more));
}

/** 2-0, 1-1 or 2-1 in the right minutes. */
const rightScore = g => g.minute >= SECOND.from && g.minute <= SECOND.to && [2, 3].includes(g.home + g.away) && Math.abs(g.home - g.away) <= 2;

/** Could this match be a bet right now? `pause` = its shots at half-time. Returns { ...second, since } or null; the price is only asked for when it could. */
export function secondNow(match, pause) {
  const g = match.second;
  if (!g || g.pause || !pause || !rightScore(g) || !Number.isFinite(g.onTarget)) return null;
  const since = { minutes: g.minute - pause.minute, onTarget: g.onTarget - pause.onTarget };
  return since.minutes >= 5 && since.onTarget >= SECOND.minOnTarget ? { ...g, since } : null;
}

/** The live price of one more goal, when it is the price for the score we know: { price, goals } or null. */
export function nextGoalPrice(quote, g) {
  const margin = 1 / quote?.over + 1 / quote?.under, goals = expectedGoals(quote?.goalsLine);
  // Another line means another score (a goal just came), or a bet on two more goals: neither is this bet.
  return quote?.line === g.home + g.away + 0.5 && margin > 1 && margin < 1.25 && goals > 0 ? { price: quote.over, goals } : null;
}

const pct = p => (p * 100).toFixed(0) + '%';

/** The matches with a ticket of this kind: a bet on the first half does not stand in the way of one on the second. */
export const secondHalfBets = tickets => new Set(tickets.flatMap(t => t.selections.filter(s => s.market === 'total').map(s => s.matchId)));

/** `secondHalf` = Map of match id to { game, price, goals } (../secondHalfPrices.js). */
export function secondHalfGoal(wallet, matches, { now = Date.now(), secondHalf } = {}) {
  const candidates = [];
  for (const match of matches) {
    const found = secondHalf?.get(match.id);
    if (!found) continue;
    const { game: g, price, goals } = found, probability = nextGoalChance(goals, g), value = probability * price, line = g.home + g.away + 0.5;
    if (!(price >= SECOND.lo && price <= SECOND.hi && value >= SECOND.minValue && value <= SECOND.maxValue)) continue;   // far above fair: an old price
    const { minute, onTarget, shots, corners, since } = g;
    candidates.push({ match, option: { market: 'total', side: 'over', line, selection: 'Total goals - over ' + line, bookmaker: 'DraftKings', price }, score: value, probability,
      details: { probability, expectedGoals: goals, live: { minute, score: g.home + '-' + g.away, onTarget, shots, corners, since } },
      rationale: g.home + '-' + g.away + ' in minute ' + minute + ' with ' + since.onTarget + ' shots on target since half-time: a ' + pct(probability) + ' chance of another goal.' });
  }
  return place(wallet, candidates, { strategy: 'liveGoal', used: secondHalfBets(wallet.tickets), exposure: 1, perScan: Infinity, now, minLegs: 1, maxLegs: 1, stake: () => SECOND.stake * 100 })
    .map(t => ({ ...t, rationale: 'Live, minute ' + t.selections[0].live.minute + ' at ' + t.selections[0].live.score + ': one more goal at ' + t.totalOdds.toFixed(2) }));
}
